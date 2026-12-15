'use strict';
const {app,BrowserWindow,dialog,ipcMain,shell,nativeImage}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{execFile}=require('node:child_process'),{promisify}=require('node:util');
const {Library,scanTree}=require('./library'),{MODELS,ENGINE,resolveModel}=require('./catalog'),{verifiedDownload,getJson,shaFile}=require('./downloads'),{createClient,sharedRoot}=require('./nucleo-ia');
const run=promisify(execFile);
let win,lib,core,job=null,changing=false,chat=null,detection=null,bootError='';
const smoke=process.argv.includes('--smoke-test')&&process.env.NUCLEO_SMOKE_DIR;
if(smoke){
 const root=path.resolve(process.env.NUCLEO_SMOKE_DIR);
 app.setPath('appData',root);app.setPath('userData',path.join(root,'profile'));
}
const single=app.requestSingleInstanceLock();if(!single)app.quit();
function event(channel,value){if(win&&!win.isDestroyed())win.webContents.send(channel,value);}
function handler(name,fn){ipcMain.handle('core:'+name,async(e,...args)=>{
 if(!win||e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame)return {ok:false,error:'Origen no autorizado.'};
 if(bootError&&name!=='state')return {ok:false,error:bootError};
 try{return {ok:true,data:await fn(...args)};}catch(err){return {ok:false,error:String(err.message||err).slice(0,650)};}
});}
async function mutate(fn){if(changing||job)throw Error('Hay una operación en curso.');changing=true;try{return await fn();}finally{changing=false;}}
async function pick(title,properties,filters=[]){const r=await dialog.showOpenDialog(win,{title,properties,filters});return r.canceled?'':r.filePaths[0]||'';}
async function confirm(message,detail){const r=await dialog.showMessageBox(win,{type:'question',title:'Núcleo IA',message,detail,buttons:['Cancelar','Confirmar'],defaultId:0,cancelId:0,noLink:true});return r.response===1;}
async function state(){
 if(bootError)return {error:bootError};
 let status;try{status=await core.status();}catch(e){status={error:e.message};}
 let free=null;try{const d=await fs.statfs(lib.data.downloadDir);free=d.bavail*d.bsize;}catch{}
 const models=await Promise.all(lib.data.models.map(async m=>{let available=false;try{const s=await fs.stat(m.file);available=s.isFile()&&s.size===m.size&&s.mtimeMs===m.mtime;}catch{}return {...m,available};}));
 let engineAvailable=false;try{const e=lib.data.engine,s=e&&await fs.stat(e.file);engineAvailable=!!(s&&s.isFile()&&s.size===e.size&&s.mtimeMs===e.mtime);}catch{}
 return {version:app.getVersion(),library:{...lib.data,models,engineAvailable},catalog:MODELS,status,hardware:{ram:Math.round(os.totalmem()/1024**3),freeRam:Math.round(os.freemem()/1024**3*10)/10,cpu:os.cpus()[0]?.model||'',cores:os.cpus().length,arch:os.arch(),disk:free},job:job&&{id:job.id},chat:!!chat};
}
function startJob(id,fn){
 if(job||changing)throw Error('Ya hay una descarga u operación en curso.');
 const ctl=new AbortController(),j={id,ctl};job=j;
 let last=0,phase='';
 const progress=d=>{const now=Date.now();if(d.phase!==phase||now-last>=150||d.done===d.total){last=now;phase=d.phase;event('core:progress',{id,...d});}};
 (async()=>{try{const data=await fn(ctl.signal,progress);event('core:finished',{id,ok:true,data});}catch(e){event('core:finished',{id,ok:false,error:ctl.signal.aborted?'Descarga pausada. Pulsa descargar para reanudar.':String(e.message||e).slice(0,650)});}finally{if(job===j)job=null;event('core:changed',{});}})();
 return {started:true,id};
}
function register(){
 handler('state',state);
 handler('discover',async()=>{detection=await lib.discover(app.getPath('appData'));return detection;});
 handler('adopt',async()=>mutate(async()=>{
  if(!detection)throw Error('Primero pulsa Detectar IA instalada.');
  const {models,engines}=detection;if(!models.length&&!engines.length)throw Error('No se encontraron archivos.');
  const detail=models.map(m=>m.file).concat(engines[0]?[engines[0].file]:[]).join('\n').slice(0,3500);
  if(!await confirm('Registrar los modelos detectados'+(!lib.data.engine&&engines.length?' y autorizar el motor encontrado':''),detail+'\nNo se moverán ni copiarán los archivos. Autoriza únicamente instalaciones propias de confianza.'))return false;
  for(const m of models)await lib.addModel(m.file,{origin:'Instalación local existente'});
  if(!lib.data.engine&&engines[0])await lib.setEngine(engines[0].file);
  detection=null;return true;
 }));
 handler('modelImport',async()=>mutate(async()=>{const f=await pick('Importar modelo local sin copiarlo',['openFile'],[{name:'GGUF',extensions:['gguf']}]);if(!f)return false;return lib.addModel(f);}));
 handler('engineImport',async()=>mutate(async()=>{const f=await pick('Seleccionar llama-server de confianza',['openFile'],process.platform==='win32'?[{name:'Ejecutable',extensions:['exe']}]:[]);if(!f)return false;if(!await confirm('Autorizar este motor local',f+'\nSe ejecutará bajo tu cuenta. Selecciona solo llama.cpp de una fuente de confianza.'))return false;return lib.setEngine(f);}));
 handler('folder',async()=>mutate(async()=>{const f=await pick('Carpeta para nuevas descargas',['openDirectory','createDirectory']);if(!f)return false;await lib.setFolder(f);return true;}));
 handler('profile',(id,model)=>mutate(()=>lib.profile(id,model)));
 handler('removeProfile',id=>mutate(async()=>{if(id==='default')throw Error('No se puede retirar el perfil predeterminado.');if(!await confirm('Retirar perfil',id+'\nNo se eliminarán modelos ni archivos.'))return false;return lib.removeProfile(id);}));
 handler('remove',(id,physical)=>mutate(async()=>{
  const m=lib.data.models.find(x=>x.id===id);if(!m)throw Error('Modelo no registrado.');
  if(!physical){if(!await confirm('Retirar de la biblioteca',m.name+'\nEl archivo permanecerá en el disco.'))return false;return lib.remove(id);}
  if(!m.managed||!m.sha||!path.basename(m.file).startsWith(m.sha.slice(0,16)+'-'))throw Error('Los modelos importados no se borran desde Núcleo IA.');
  if(!await confirm('Borrar definitivamente este modelo descargado',m.file+'\nLas aplicaciones que utilicen esta ruta perderán el acceso. No se borrará si el motor está ocupado.'))return false;
  return core.withMaintenance(async signal=>{const s=await fs.lstat(m.file);if(s.isSymbolicLink()||!s.isFile()||s.size!==m.size||s.mtimeMs!==m.mtime)throw Error('El archivo cambió. No se borrará.');signal.throwIfAborted();await fs.unlink(m.file);return lib.remove(id);});
 }));
 handler('download',async id=>{
  const known=MODELS.find(m=>m.id===id);if(!known)throw Error('Modelo no disponible.');
  if(!await confirm('Descargar '+known.name,known.repo+'\nLicencia: '+known.license+'\nQ4_K_M. '+(known.known?'':'Compatibilidad pendiente de prueba. Solo texto por ahora. ')+'Sin suscripción.'))return false;
  return startJob(id,async(signal,progress)=>{
   const spec=await resolveModel(id,getJson);
   for(const m of lib.data.models.filter(x=>x.catalogId===id||path.basename(x.file).toLowerCase()===spec.file.toLowerCase())){
    if(m.size===spec.size){try{if(await shaFile(m.file,signal,n=>progress({phase:'Comprobando copia existente',done:n,total:spec.size}))===spec.sha)return lib.addModel(m.file,{...m,sha:spec.sha,catalogId:id});}catch(e){signal.throwIfAborted();}}
   }
   const dest=await verifiedDownload(spec,lib.data.downloadDir,{signal,progress});
   return lib.addModel(dest,{name:spec.name,origin:spec.repo,catalogId:id,sha:spec.sha,managed:true});
  });
 });
 handler('engineDownload',async()=>{
  if(process.platform!=='win32'||os.arch()!=='x64')throw Error('La descarga automática inicial es para Windows x64.');
  if(!await confirm('Instalar llama.cpp CPU x64','Descarga verificada de unos 25 MB. Se conservará el motor anterior. No se descargará ningún modelo.'))return false;
  return startJob('engine',async(signal,progress)=>{
   const archive=await verifiedDownload(ENGINE,path.join(lib.root,'descargas'),{signal,progress}),folder=path.join(lib.root,'motores','b12815-'+crypto.randomUUID());
   await fs.mkdir(folder,{recursive:true});
   try{signal.throwIfAborted();progress({phase:'Preparando motor',done:1,total:1});
    await run('powershell.exe',['-NoProfile','-NonInteractive','-Command','Expand-Archive -LiteralPath $env:NUCLEO_ARCHIVE -DestinationPath $env:NUCLEO_DEST -ErrorAction Stop'],{windowsHide:true,timeout:120000,signal,env:{...process.env,NUCLEO_ARCHIVE:archive,NUCLEO_DEST:folder}});
    const files=await scanTree(folder,3),exe=files.find(f=>path.basename(f).toLowerCase()==='llama-server.exe');if(!exe)throw Error('El paquete no contiene llama-server.');
    signal.throwIfAborted();return await lib.setEngine(exe);
   }catch(e){await fs.rm(folder,{recursive:true,force:true});throw e;}
  });
 });
 handler('pause',()=>{if(!job)return false;job.ctl.abort();return true;});
 handler('stop',()=>core.stopIfIdle());
 handler('connect',async()=>{await core.ensure();return core.status();});
 handler('openModelPage',async id=>{const m=MODELS.find(x=>x.id===id);if(!m)throw Error('Modelo no disponible.');await shell.openExternal('https://huggingface.co/'+m.repo);});
 handler('chat',async(id,messages)=>{
  if(chat)throw Error('Ya hay una conversación en curso.');
  if(!Array.isArray(messages)||messages.length<1||messages.length>18||messages.some(m=>!m||!['user','assistant'].includes(m.role)||typeof m.content!=='string'||!m.content.trim()||m.content.length>12000))throw Error('Conversación no válida.');
  const ctl=new AbortController();chat=ctl;
  try{
   const selection=await lib.selection('default',id),body={stream:false,max_tokens:1800,messages:[{role:'system',content:'Eres un asistente útil. Responde en español salvo que se pida otro idioma. Devuelve solo JSON válido con la clave respuesta de texto: {"respuesta":"..."}.'},...messages.map(m=>({role:m.role,content:m.content}))]};
   const r=await core.chat(selection,body,AbortSignal.any([ctl.signal,AbortSignal.timeout(20*60000)]));const d=await r.json();
   if(!r.ok)throw Error(typeof d.error==='string'?d.error:d.error?.message||'Error del motor.');
   const choice=d.choices?.[0],raw=choice?.message?.content;if(typeof raw!=='string'||!raw.trim())throw Error('El modelo no devolvió texto.');
   let answer=raw;try{const v=JSON.parse(raw);if(typeof v.respuesta==='string')answer=v.respuesta;}catch{}
   return {answer:answer.slice(0,12000),truncated:choice.finish_reason==='length'};
  }finally{if(chat===ctl)chat=null;event('core:changed',{});}
 });
 handler('cancelChat',()=>{if(!chat)return false;chat.abort();return true;});
}
if(single){
 app.whenReady().then(async()=>{
  const root=sharedRoot(app.getPath('appData'));
  try{lib=await new Library(root).load();core=createClient({root});}catch(e){bootError='No se pudo abrir la biblioteca: '+e.message;}
  if(process.platform==='win32')app.setAppUserModelId('local.docentech.nucleoia');
  const icon=nativeImage.createFromPath(path.join(__dirname,'brand','icon.png'));
  register();win=new BrowserWindow({width:1200,height:820,minWidth:780,minHeight:610,show:!smoke,title:'Núcleo IA',icon,backgroundColor:'#111820',webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  win.setMenu(null);win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());await win.loadFile('index.html');
  if(smoke){
   try{
    if(bootError)throw Error(bootError);if(icon.isEmpty()||icon.getSize().width!==512)throw Error('Icono de aplicación no válido.');
    const result=await win.webContents.executeJavaScript("(async()=>{for(let i=0;i<60;i++){if(document.getElementById('content')?.textContent.includes('Reutiliza tu IA existente'))break;await new Promise(r=>setTimeout(r,100));}const initial=document.getElementById('content').textContent;const logo=document.querySelector('.brand img');if(!logo||!logo.complete||!logo.naturalWidth)throw Error('No se mostró el logotipo');document.querySelector('[data-view=catalog]').click();const catalog=document.getElementById('content').textContent;document.querySelector('[data-view=library]').click();const library=document.getElementById('content').textContent;document.querySelector('[data-view=apps]').click();return {initial,catalog,library,apps:document.getElementById('content').textContent,api:!!window.nucleo};})()");
    if(!result.api||!result.initial.includes('Reutiliza tu IA existente')||!result.catalog.includes('Qwen3 4B')||!result.library.includes('Biblioteca de modelos')||!result.apps.includes('No hay perfiles personalizados')||/\b(Tiza|Trazo|Creativa|Pizarra Local)\b/i.test([result.initial,result.catalog,result.library,result.apps].join(' ')))throw Error('La interfaz no mostró los módulos esperados');
    await fs.writeFile(path.join(path.resolve(process.env.NUCLEO_SMOKE_DIR),'ui-ok.json'),JSON.stringify({ok:true}));
    app.exit(0);
   }catch(e){await fs.writeFile(path.join(path.resolve(process.env.NUCLEO_SMOKE_DIR),'ui-error.txt'),String(e.stack||e)).catch(()=>{});app.exit(1);}
  }
 }).catch(e=>{console.error(e);app.exit(1);});
 app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus();}});
 app.on('window-all-closed',()=>app.quit());app.on('before-quit',()=>{job?.ctl.abort();chat?.abort();});
}
