'use strict';
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),crypto=require('node:crypto');
const {MODELS}=require('./catalog');
const {verifySelection,runtimeOptions}=require('./nucleo-ia');
const ID=/^[a-zA-Z0-9_-]{1,80}$/;
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const canonical=s=>process.platform==='win32'?s.toLowerCase():s;
async function modelFile(file){
 const real=await fsp.realpath(file),s=await fsp.stat(real);
 if(!s.isFile()||!real.toLowerCase().endsWith('.gguf')||s.size<=1024||/^(mmproj|mtp-)/i.test(path.basename(real))||/-\d{5}-of-\d{5}\.gguf$/i.test(real))throw Error('Elige un GGUF de texto completo, no un adaptador ni un archivo dividido.');
 const f=await fsp.open(real,'r');try{const b=Buffer.alloc(4);await f.read(b,0,4,0);if(b.toString()!=='GGUF')throw Error('El archivo no tiene cabecera GGUF.');}finally{await f.close();}
 return {file:real,size:s.size,mtime:s.mtimeMs};
}
async function engineFile(file){
 const real=await fsp.realpath(file),s=await fsp.stat(real);
 if(!s.isFile()||!s.size||path.basename(real).toLowerCase()!==(process.platform==='win32'?'llama-server.exe':'llama-server'))throw Error('Selecciona llama-server de una fuente de confianza.');
 return {file:real,size:s.size,mtime:s.mtimeMs};
}
async function scanTree(dir,depth=4,max=1200){
 const found=[];let seen=0;
 async function walk(d,k){if(k<0||seen>=max)return;let list;try{list=await fsp.readdir(d,{withFileTypes:true});}catch{return;}
  for(const e of list){if(++seen>max)return;const file=path.join(d,e.name);if(e.isSymbolicLink())continue;if(e.isDirectory())await walk(file,k-1);else if(e.isFile()&&(/\.gguf$/i.test(e.name)||/^llama-server(?:\.exe)?$/i.test(e.name)))found.push(file);}
 }await walk(dir,depth);return found;
}
class Library{
 constructor(root){this.root=root;this.file=path.join(root,'biblioteca-v1.json');this.data={version:1,engine:null,models:[],profiles:{default:''},runtime:runtimeOptions(),downloadDir:path.join(root,'modelos')};}
 async load(){
  await fsp.mkdir(this.root,{recursive:true,mode:0o700});try{const s=await fsp.lstat(this.file);if(!s.isFile()||s.isSymbolicLink()||s.size>2*1024**2)throw Error('Biblioteca no válida.');
   const d=JSON.parse(await fsp.readFile(this.file,'utf8'));if(d.version!==1||!Array.isArray(d.models)||!d.profiles||typeof d.downloadDir!=='string')throw Error('Formato de biblioteca no compatible.');this.data=d;this.data.runtime=runtimeOptions(d.runtime);
   // Normalize labels from earlier versions, without changing stored file paths.
   for(const m of this.data.models)if(typeof m.origin==='string'&&m.origin.startsWith('Instalación existente de '))m.origin='Instalación local existente';
  }catch(e){if(e.code!=='ENOENT')throw e;}
  if(this.data.downloadDir===path.join(this.root,'modelos'))await fsp.mkdir(this.data.downloadDir,{recursive:true});
  return this;
 }
 async save(){
  const tmp=this.file+'.'+crypto.randomUUID()+'.tmp';try{await fsp.writeFile(tmp,JSON.stringify(this.data,null,2),{flag:'wx',mode:0o600});await fsp.rename(tmp,this.file);}finally{await fsp.rm(tmp,{force:true});}
 }
 async addModel(file,metadata={}){
  const v=await modelFile(file),id='m-'+hash(canonical(v.file)).slice(0,24);
  const prior=this.data.models.find(m=>m.id===id);
  const known=MODELS.find(m=>m.file.toLowerCase()===path.basename(v.file).toLowerCase()&&m.size===v.size);
  const model={...v,id,name:metadata.name||known?.name||prior?.name||path.basename(v.file),origin:metadata.origin||prior?.origin||'Referencia local',catalogId:metadata.catalogId||known?.id||prior?.catalogId||'',sha:metadata.sha||prior?.sha||'',kind:metadata.kind||prior?.kind||'chat',projector:prior?.projector||null,runtime:prior?.runtime||null,managed:metadata.managed===true||prior?.managed===true};
  if(prior)Object.assign(prior,model);else this.data.models.push(model);
  if(!this.data.profiles.default)this.data.profiles.default=id;
  await this.save();return model;
 }
 async setEngine(file){this.data.engine=await engineFile(file);await this.save();return this.data.engine;}
 async discover(appData){
  // Recognize local IA directories generically, without depending on application names.
  const candidates=[this.data.downloadDir,path.join(this.root,'motores'),path.join(appData,'ia-local')];
  for(const e of await fsp.readdir(appData,{withFileTypes:true}).catch(()=>[]))if(e.isDirectory()&&!e.isSymbolicLink())candidates.push(path.join(appData,e.name,'ia-local'));
  const roots=new Set();
  for(const dir of candidates){try{const st=await fsp.lstat(dir);if(st.isDirectory()&&!st.isSymbolicLink())roots.add(await fsp.realpath(dir));}catch{}}
  const models=[],engines=[];
  for(const root of roots)for(const file of await scanTree(root)){
    try{if(/\.gguf$/i.test(file))models.push(await modelFile(file));else engines.push(await engineFile(file));}catch{}
  }
  // Detection is read only. User must explicitly authorize an engine before it executes.
  return {models:[...new Map(models.map(m=>[canonical(m.file),m])).values()],engines:[...new Map(engines.map(e=>[canonical(e.file),e])).values()]};
 }
 async setFolder(file){const real=await fsp.realpath(file);if(!(await fsp.stat(real)).isDirectory())throw Error('Selecciona una carpeta.');this.data.downloadDir=real;await this.save();}
 async profile(app,id){
  if(typeof app!=='string'||!ID.test(app)||['__proto__','constructor','prototype'].includes(app))throw Error('Identificador de cliente inválido.');
  if(typeof id!=='string'||id&&!this.data.models.some(m=>m.id===id))throw Error('Modelo no disponible.');
  this.data.profiles[app]=id;await this.save();
 }
 async removeProfile(app){
  if(typeof app!=='string'||app==='default'||!Object.hasOwn(this.data.profiles,app))return false;
  delete this.data.profiles[app];await this.save();return true;
 }
 async selection(app='default',id=''){
  const m=this.data.models.find(m=>m.id===(id||(Object.hasOwn(this.data.profiles,app)?this.data.profiles[app]:'')||this.data.profiles.default)),e=this.data.engine;
  if(!m||!e)throw Error('Selecciona un motor y un modelo en la biblioteca.');
  const s={engine:e.file,model:m.file,engineSize:e.size,engineMtime:e.mtime,modelSize:m.size,modelMtime:m.mtime,projector:m.projector?.file,projectorSize:m.projector?.size,projectorMtime:m.projector?.mtime,options:{...this.data.runtime,...m.runtime},mode:m.kind==='embedding'?'embedding':'chat'};await verifySelection(s);return s;
 }
 async setRuntime(options){this.data.runtime=runtimeOptions(options);await this.save();return this.data.runtime;}
 async configureModel(id,kind,projector){
  const m=this.data.models.find(x=>x.id===id);if(!m)throw Error('Modelo no registrado.');
  if(!['chat','embedding','vision'].includes(kind))throw Error('Tipo de modelo inválido.');
  let p=null;if(kind==='vision'){
    if(!projector)throw Error('Selecciona el proyector GGUF compatible.');
    const file=await fsp.realpath(projector),st=await fsp.stat(file);if(!file.toLowerCase().endsWith('.gguf')||!st.isFile()||st.size<1024||file===m.file)throw Error('Proyector inválido.');
    const h=await fsp.open(file,'r');try{const b=Buffer.alloc(4);await h.read(b,0,4,0);if(b.toString()!=='GGUF')throw Error('Proyector inválido.');}finally{await h.close();}
    p={file,size:st.size,mtime:st.mtimeMs};
  }
  m.kind=kind;m.projector=p;await this.save();return m;
 }
 async remove(id){const m=this.data.models.find(m=>m.id===id);if(!m)return false;
  this.data.models=this.data.models.filter(x=>x.id!==id);for(const [k,v] of Object.entries(this.data.profiles))if(v===id)this.data.profiles[k]='';
  if(!this.data.profiles.default&&this.data.models.length)this.data.profiles.default=this.data.models[0].id;
  await this.save();return true;
 }
}
module.exports={Library,modelFile,engineFile,scanTree};
