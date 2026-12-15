'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
async function read(root,name,defaults){try{const p=path.join(root,name),st=await fs.lstat(p);if(!st.isFile()||st.isSymbolicLink()||st.size>256*1024)throw Error('Archivo de configuración inválido.');return JSON.parse(await fs.readFile(p,'utf8'));}catch(e){if(e.code==='ENOENT')return defaults;throw e;}}
async function write(root,name,data){await fs.mkdir(root,{recursive:true,mode:0o700});const file=path.join(root,name),tmp=file+'.'+crypto.randomUUID()+'.tmp';try{await fs.writeFile(tmp,JSON.stringify(data,null,2),{flag:'wx',mode:0o600});await fs.rename(tmp,file);}finally{await fs.rm(tmp,{force:true});}}
class ApiConfig{
 constructor(root){this.root=root;this.data={enabled:false,autoStart:false,keys:[]};}
 async load(){const d=await read(this.root,'api-v1.json',this.data);if(!Array.isArray(d.keys))throw Error('Credenciales no válidas.');this.data=d;return this;}
 async save(){await write(this.root,'api-v1.json',this.data);}
 info(){return {enabled:this.data.enabled===true,autoStart:this.data.autoStart===true,keys:this.data.keys.map(({hash,...k})=>k)};}
 async configure(enabled,autoStart){this.data.enabled=enabled===true;this.data.autoStart=this.data.enabled&&autoStart===true;await this.save();return this.info();}
 async issue(name,profile,models,scopes){
  name=typeof name==='string'?name.trim():'';
  if(!name||name.length>80||typeof profile!=='string'||!(/^[A-Za-z0-9_-]{1,80}$/.test(profile))||!Array.isArray(models)||models.length>100||models.some(x=>typeof x!=='string'||!/^m-[a-f0-9]{24}$/.test(x))||!Array.isArray(scopes)||!scopes.length||scopes.some(x=>!['chat','embeddings'].includes(x)))throw Error('Datos de credencial inválidos.');
  if(this.data.keys.length>=100)throw Error('Límite de credenciales alcanzado; retira las que no uses.');
  const token='nia_'+crypto.randomBytes(32).toString('hex'),entry={id:crypto.randomUUID(),name,profile,models:[...new Set(models)],scopes:[...new Set(scopes)],created:new Date().toISOString(),hash:hash(token)};
  this.data.keys.push(entry);await this.save();return {id:entry.id,token};
 }
 async revoke(id){this.data.keys=this.data.keys.filter(k=>k.id!==id);await this.save();return this.info();}
}
module.exports={ApiConfig,read,write};
