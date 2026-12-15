'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {write}=require('./api-config');
const LIMIT=1600000;
function chunks(text){
 const clean=text.replace(/\r\n/g,'\n').replace(/\0/g,'').trim();if(!clean)return [];
 const result=[];let pos=0;while(pos<clean.length){let end=Math.min(pos+1500,clean.length);if(end<clean.length){const cut=clean.lastIndexOf('\n',end);if(cut>pos+600)end=cut;}
 result.push(clean.slice(pos,end));if(end===clean.length)break;pos=Math.max(pos+1,end-150);}
 return result;
}
function tokens(t){return new Set((t.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu,'').match(/[\p{L}\p{N}]{2,}/gu)||[]).slice(0,3000));}
function lexical(query,parts,max=5){const q=tokens(query);return parts.map(p=>{const t=tokens(p.text);let score=0;for(const x of q)if(t.has(x))score++;return {...p,score:score/Math.sqrt(Math.max(1,t.size))};}).filter(p=>p.score>0).sort((a,b)=>b.score-a.score).slice(0,max);}
function cosine(a,b){if(!Array.isArray(a)||a.length!==b.length)return -1;let xy=0,xx=0,yy=0;for(let i=0;i<a.length;i++){if(!Number.isFinite(a[i])||!Number.isFinite(b[i]))return -1;xy+=a[i]*b[i];xx+=a[i]*a[i];yy+=b[i]*b[i];}return xx&&yy?xy/Math.sqrt(xx*yy):-1;}
class Knowledge{
 constructor(root){this.root=root;this.docs=[];}
 async load(){try{const p=path.join(this.root,'documentos-v1.json'),st=await fs.lstat(p);if(!st.isFile()||st.isSymbolicLink()||st.size>14*1024**2)throw Error('Biblioteca de documentos inválida.');this.docs=JSON.parse(await fs.readFile(p,'utf8'));if(!Array.isArray(this.docs))throw Error('Biblioteca de documentos inválida.');}catch(e){if(e.code!=='ENOENT')throw e;}return this;}
 info(){return this.docs.map(({parts,...d})=>({...d,chunks:parts.length}));}
 async save(){await write(this.root,'documentos-v1.json',this.docs);}
 async add(file){
  const st=await fs.stat(file);if(!st.isFile()||st.size>LIMIT||!/\.(txt|md|csv|json|log)$/i.test(file))throw Error('Importa un archivo de texto, Markdown, CSV, JSON o LOG de hasta 1,6 MB.');
  const text=await fs.readFile(file,'utf8'),size=Buffer.byteLength(text);
  if(text.includes('\ufffd'))throw Error('El documento debe estar en UTF-8.');
  if(this.docs.reduce((n,d)=>n+d.size,0)+size>LIMIT*4)throw Error('Límite total de documentos alcanzado.');
  const sha=crypto.createHash('sha256').update(text).digest('hex');
  const old=this.docs.find(d=>d.sha===sha);if(old)return this.info();
  const id=crypto.randomUUID(),name=path.basename(file),parts=chunks(text).map((text,i)=>({id:id+':'+i,name,text}));
  if(!parts.length)throw Error('El archivo está vacío.');
  this.docs.push({id,name,size,sha,parts});await this.save();return this.info();
 }
 async remove(id){this.docs=this.docs.filter(d=>d.id!==id);await this.save();return this.info();}
 parts(ids){if(!Array.isArray(ids)||!ids.length)return [];return this.docs.filter(d=>ids.includes(d.id)).flatMap(d=>d.parts);}
 async retrieve(query,ids,{embed=null,signal=null}={}){
  const all=this.parts(ids);if(!all.length)return [];
  const preliminary=lexical(query,all,24);
  if(!embed)return preliminary.slice(0,5);
  // Bound the candidate count to prevent unbounded inference. Semantic reranking stays local.
  const candidates=preliminary.length?preliminary:all.slice(0,24);
  const vectors=await embed([query,...candidates.map(x=>x.text)],signal);
  if(!Array.isArray(vectors)||vectors.length!==candidates.length+1||!Array.isArray(vectors[0]))throw Error('El modelo de embeddings devolvió una respuesta incompatible.');
  return candidates.map((p,i)=>({...p,score:cosine(vectors[0],vectors[i+1])})).sort((a,b)=>b.score-a.score).slice(0,5);
 }
}
module.exports={Knowledge,chunks,lexical,cosine};
