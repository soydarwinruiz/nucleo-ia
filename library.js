'use strict';
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),crypto=require('node:crypto');
const {MODELS}=require('./catalog');
const {verifySelection,runtimeOptions}=require('./nucleo-ia');
const {shaFile}=require('./downloads');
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
  }catch(e){if(e.code!=='ENOENT'){
    // Keep the corrupt original for diagnosis; recover the last valid metadata snapshot only.
    const backup=this.file+'.bak';let d;
    try{const st=await fsp.lstat(backup);if(!st.isFile()||st.isSymbolicLink()||st.size>2*1024**2)throw Error('Respaldo inválido.');d=JSON.parse(await fsp.readFile(backup,'utf8'));if(d.version!==1||!Array.isArray(d.models)||!d.profiles||typeof d.downloadDir!=='string')throw Error('Respaldo incompatible.');}catch{throw e;}
    const original=this.file+'.corrupt-'+Date.now();await fsp.rename(this.file,original);
    const tmp=this.file+'.'+crypto.randomUUID()+'.tmp';try{await fsp.writeFile(tmp,JSON.stringify(d,null,2),{flag:'wx',mode:0o600});await fsp.rename(tmp,this.file);}catch(err){await fsp.rename(original,this.file).catch(()=>{});throw err;}finally{await fsp.rm(tmp,{force:true});}
    this.data=d;this.data.runtime=runtimeOptions(d.runtime);this.recovered=true;
  }}
  if(this.data.downloadDir===path.join(this.root,'modelos'))await fsp.mkdir(this.data.downloadDir,{recursive:true});
  return this;
 }
 async save(){
  const tmp=this.file+'.'+crypto.randomUUID()+'.tmp',backup=this.file+'.bak',btmp=backup+'.'+crypto.randomUUID()+'.tmp';
  const data=JSON.stringify(this.data,null,2);if(Buffer.byteLength(data)>2*1024**2)throw Error('La biblioteca excede el límite de metadatos.');
  try{
    await fsp.writeFile(tmp,data,{flag:'wx',mode:0o600});
    try{const st=await fsp.lstat(this.file);if(!st.isFile()||st.isSymbolicLink()||st.size>2*1024**2)throw Error('La biblioteca anterior no es válida.');const old=await fsp.readFile(this.file,'utf8');const parsed=JSON.parse(old);if(parsed.version!==1||!Array.isArray(parsed.models))throw Error('La biblioteca anterior no es válida.');await fsp.writeFile(btmp,old,{flag:'wx',mode:0o600});await fsp.rename(btmp,backup);}catch(e){if(e.code!=='ENOENT')throw e;}
    await fsp.rename(tmp,this.file);
  }finally{await fsp.rm(tmp,{force:true});await fsp.rm(btmp,{force:true});}
 }
 async addModel(file,metadata={}){
  const v=await modelFile(file);
  const prior=this.data.models.find(m=>canonical(m.file)===canonical(v.file));
  let id=prior?.id||'m-'+hash(canonical(v.file)).slice(0,24);
  if(!prior&&this.data.models.some(m=>m.id===id))id='m-'+hash(canonical(v.file)+':'+crypto.randomUUID()).slice(0,24);
  if(prior?.sha&&(prior.size!==v.size||prior.mtime!==v.mtime)&&await shaFile(v.file)!==prior.sha)throw Error('El archivo registrado fue alterado. Importa el nuevo archivo en otra ruta.');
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
 async repair(id,file){
   const m=this.data.models.find(x=>x.id===id);if(!m)throw Error('Modelo no registrado.');
   const v=await modelFile(file);if(v.size!==m.size)throw Error('El tamaño del archivo no coincide.');
   if(this.data.models.some(x=>x.id!==id&&canonical(x.file)===canonical(v.file)))throw Error('Ese archivo ya tiene otra referencia.');
   if(m.sha&&await shaFile(v.file)!==m.sha)throw Error('La huella del modelo no coincide.');
   if(canonical(v.file)!==canonical(m.file))m.managed=false;Object.assign(m,v);await this.save();return m;
 }
 async migrate(id,dir,signal,progress){
   const m=this.data.models.find(x=>x.id===id);if(!m)throw Error('Modelo no registrado.');
   const source=await modelFile(m.file);if(source.size!==m.size||source.mtime!==m.mtime)throw Error('El modelo cambió; repara la referencia.');
   const target=await fsp.realpath(dir),stat=await fsp.statfs(target);if(stat.bavail*stat.bsize<source.size+32*1024**2)throw Error('Espacio insuficiente.');
   const sha=await shaFile(source.file,signal,n=>progress({phase:'Verificando original',done:n,total:source.size}));if(m.sha&&m.sha!==sha)throw Error('La huella del original cambió.');
   const dest=path.join(target,sha.slice(0,16)+'-'+path.basename(source.file).replace(/^[a-f0-9]{16}-/,''));
   if(canonical(source.file)===canonical(dest))return m;
   if(this.data.models.some(x=>x.id!==id&&canonical(x.file)===canonical(dest)))throw Error('La ruta de destino ya está registrada en la biblioteca.');
   let created=false;
   try{
    try{const existing=await fsp.lstat(dest);if(!existing.isFile()||existing.isSymbolicLink()||existing.size!==source.size)throw Error('Ya existe un archivo distinto en el destino.');}
    catch(e){if(e.code!=='ENOENT')throw e;
      const partial=dest+'.migration-'+crypto.randomUUID();let n=0;
      const {Transform}=require('node:stream'),{pipeline}=require('node:stream/promises');
      try{await pipeline(fs.createReadStream(source.file),new Transform({transform(c,_e,cb){n+=c.length;progress({phase:'Copiando modelo',done:n,total:source.size});cb(null,c);}}),fs.createWriteStream(partial,{flags:'wx',mode:0o600}),{signal});signal.throwIfAborted();
        if(await shaFile(partial,signal)!==sha)throw Error('La copia no coincide.');
        try{await fsp.link(partial,dest);}
        catch(e){if(!['EPERM','ENOTSUP','EOPNOTSUPP','EXDEV'].includes(e.code))throw e;
          try{await fsp.lstat(dest);throw Error('El destino ya existe.');}catch(x){if(x.code!=='ENOENT')throw x;}
          await fsp.rename(partial,dest);
        }created=true;
      }finally{await fsp.rm(partial,{force:true});}
    }
    if(await shaFile(dest,signal,n=>progress({phase:'Verificando destino',done:n,total:source.size}))!==sha)throw Error('La copia no coincide.');
    signal.throwIfAborted();const v=await modelFile(dest);const previous={...m};Object.assign(m,v,{sha,managed:created});
    try{await this.save();return m;}catch(e){Object.assign(m,previous);throw e;}
   }catch(e){if(created)await fsp.rm(dest,{force:true}).catch(()=>{});throw e;}
 }
 async duplicates(signal,progress){
   const rows=[],sizes=new Map();for(const m of this.data.models){const list=sizes.get(m.size)||[];list.push(m);sizes.set(m.size,list);}
   for(const group of sizes.values())if(group.length>1){const hashes=new Map();
     for(const m of group){signal.throwIfAborted();const v=await modelFile(m.file);if(v.size!==m.size)continue;const sha=await shaFile(m.file,signal,n=>progress({phase:'Comprobando '+m.name,done:n,total:m.size}));const l=hashes.get(sha)||[];l.push({id:m.id,name:m.name,file:m.file});hashes.set(sha,l);}
     for(const [sha,items] of hashes)if(items.length>1)rows.push({sha,items});
   }return rows;
 }
 async remove(id){const m=this.data.models.find(m=>m.id===id);if(!m)return false;
  this.data.models=this.data.models.filter(x=>x.id!==id);for(const [k,v] of Object.entries(this.data.profiles))if(v===id)this.data.profiles[k]='';
  if(!this.data.profiles.default&&this.data.models.length)this.data.profiles.default=this.data.models[0].id;
  await this.save();return true;
 }
}
module.exports={Library,modelFile,engineFile,scanTree};
