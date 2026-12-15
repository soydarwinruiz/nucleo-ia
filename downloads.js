'use strict';
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),crypto=require('node:crypto');
const {Readable,Transform}=require('node:stream');const {pipeline}=require('node:stream/promises');
function allowed(u){
 const x=new URL(u);return x.protocol==='https:'&&!x.username&&!x.password&&(!x.port||x.port==='443')&&((['huggingface.co','hf.co','github.com','release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com','cas-bridge.xethub.hf.co'].includes(x.hostname)||x.hostname==='api.github.com'&&/^\/repos\/soydarwinruiz\/nucleo-ia\/releases\/assets\/\d+$/.test(x.pathname))||x.hostname.endsWith('.huggingface.co')||x.hostname.endsWith('.hf.co'));
}
async function request(url,{headers={},signal,fetcher=fetch}={}){
 for(let i=0;i<8;i++){
  if(!allowed(url))throw Error('Origen de descarga no autorizado.');
  const r=await fetcher(url,{headers,signal,redirect:'manual'});
  if(![301,302,303,307,308].includes(r.status))return r;
  const next=r.headers.get('location');await r.body?.cancel();if(!next)throw Error('Redirección inválida.');
  url=new URL(next,url).href;
 }throw Error('Demasiadas redirecciones.');
}
async function getJson(url){
 const r=await request(url,{signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('No se pudo consultar el catálogo: HTTP '+r.status);
 const chunks=[];let n=0;for await(const c of r.body){n+=c.length;if(n>4*1024**2)throw Error('Metadatos demasiado extensos.');chunks.push(Buffer.from(c));}return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function shaFile(file,signal,progress=()=>{}){
 const h=crypto.createHash('sha256');let n=0;for await(const c of fs.createReadStream(file,{signal})){h.update(c);n+=c.length;progress(n);}return h.digest('hex');
}
async function regular(file){
 try{const st=await fsp.lstat(file);if(st.isSymbolicLink()||!st.isFile())throw Error('Archivo no regular: '+path.basename(file));return st;}catch(e){if(e.code==='ENOENT')return null;throw e;}
}
async function verifiedDownload(spec,directory,{signal,progress=()=>{},fetcher=fetch}={}){
 if(!/^[A-Za-z0-9._-]+$/.test(spec.file)||!Number.isSafeInteger(spec.size)||spec.size<1||!/^[0-9a-f]{64}$/.test(spec.sha)||!allowed(spec.url))throw Error('Metadatos de descarga inválidos.');
 await fsp.mkdir(directory,{recursive:true});const dir=await fsp.realpath(directory);
 const dest=path.join(dir,spec.sha.slice(0,16)+'-'+spec.file),partial=dest+'.partial';
 const existing=await regular(dest);if(existing){if(existing.size===spec.size&&await shaFile(dest,signal)===spec.sha)return dest;throw Error('El archivo final no coincide con la huella; no se sobrescribirá.');}
 let offset=(await regular(partial))?.size||0;
 if(offset>spec.size){await fsp.unlink(partial);offset=0;}
 const space=await fsp.statfs(dir);if(space.bavail*space.bsize<spec.size-offset+32*1024**2)throw Error('No hay espacio suficiente en el disco.');
 if(offset<spec.size){
  let r=await request(spec.url,{headers:offset?{Range:'bytes='+offset+'-'}:{},signal,fetcher});
  if(r.status===200&&offset){offset=0;}
  else if(r.status===206){const range=r.headers.get('content-range')||'';if(!range.startsWith('bytes '+offset+'-')||!range.endsWith('/'+spec.size)){await r.body?.cancel();throw Error('El servidor devolvió un rango incorrecto.');}}
  else if(r.status!==200){await r.body?.cancel();throw Error('Descarga HTTP '+r.status);}
  let n=offset;const count=new Transform({transform(c,_e,cb){n+=c.length;if(n>spec.size)return cb(Error('La descarga supera el tamaño esperado.'));progress({phase:'Descargando',done:n,total:spec.size});cb(null,c);}});
  await pipeline(Readable.fromWeb(r.body),count,fs.createWriteStream(partial,{flags:offset?'a':'w',mode:0o600}),{signal});
 }
 if((await regular(partial))?.size!==spec.size)throw Error('Descarga incompleta. Pulsa Descargar para continuar.');
 if(await shaFile(partial,signal,n=>progress({phase:'Verificando SHA-256',done:n,total:spec.size}))!==spec.sha){await fsp.unlink(partial);throw Error('La huella no coincide; se descartó la descarga alterada.');}
 signal?.throwIfAborted();
 // Keep the final file immutable and avoid replacing existing files.
 try{await fsp.link(partial,dest);await fsp.unlink(partial);}
 catch(e){
  // FAT/exFAT removable storage may not support hard links. The app has a single writer.
  if(!['EPERM','ENOTSUP','EOPNOTSUPP','EXDEV'].includes(e.code)||await regular(dest))throw e;
  await fsp.rename(partial,dest);
 }
 return dest;
}
module.exports={allowed,request,getJson,shaFile,verifiedDownload};
