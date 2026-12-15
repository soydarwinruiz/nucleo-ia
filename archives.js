'use strict';
// Use the Windows inbox bsdtar, not the PowerShell archive module (which
// can load incompatible .NET Compression assemblies on newer runners).
// Only call this with an official archive after its SHA-256 has been verified.
const fs=require('node:fs/promises'),path=require('node:path'),{execFile}=require('node:child_process'),{promisify}=require('node:util');
const run=promisify(execFile);
function tarExecutable(platform=process.platform,systemRoot=process.env.SystemRoot){
 return platform==='win32'?path.win32.join(systemRoot||'C:\\Windows','System32','tar.exe'):'tar';
}
async function extractVerifiedArchive(archive,directory,{signal,timeout=180000}={}){
 if(!path.isAbsolute(archive)||!path.isAbsolute(directory)||!/\.(zip|tar\.gz|tgz)$/i.test(archive))throw Error('Ruta o formato del archivo no válido.');
 signal?.throwIfAborted();
 const file=await fs.lstat(archive);if(!file.isFile()||file.isSymbolicLink()||file.size===0)throw Error('Paquete no válido.');
 await fs.mkdir(directory,{recursive:true});
 const dir=await fs.lstat(directory);if(!dir.isDirectory()||dir.isSymbolicLink())throw Error('Carpeta de extracción no válida.');
 try{
  // Absolute executable, no shell, and individual argument boundaries.
  await run(tarExecutable(),['-xf',archive,'-C',directory],{windowsHide:true,timeout,signal,maxBuffer:1024*1024});
 }catch(e){
  signal?.throwIfAborted();
  if(e.code==='ENOENT')throw Error('No se encontró el descompresor tar del sistema. En Windows se requiere Windows 10/11 con tar.exe.');
  throw Error('No se pudo extraer el paquete verificado: '+String(e.stderr||e.message||e).slice(0,500));
 }
 signal?.throwIfAborted();
}
module.exports={tarExecutable,extractVerifiedArchive};
