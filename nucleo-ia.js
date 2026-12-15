'use strict';
// Nucleo IA v1 - local inference protocol for compatible desktop clients.
// One authenticated per-user broker, launched on demand.
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),crypto=require('node:crypto'),http=require('node:http'),net=require('node:net');
const {spawn}=require('node:child_process');
const PROTOCOL=1,FEATURES=2,HOST='127.0.0.1',IDLE=5*60000,MAX_BODY=12*1024*1024,MAX_QUEUE=8;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const rand=()=>crypto.randomBytes(32).toString('hex');
const digest=v=>crypto.createHash('sha256').update(v).digest('hex');
const proof=(key,nonce)=>crypto.createHmac('sha256',key).update('DocenTech Nucleo IA v1:'+nonce).digest('hex');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&Buffer.byteLength(a)===Buffer.byteLength(b)&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
function sharedRoot(appData){return path.join(appData,'DocenTech','NucleoIA');}
function portFor(root){const s=path.resolve(root);return 32000+parseInt(digest(process.platform==='win32'?s.toLowerCase():s).slice(0,8),16)%20000;}
function assertRoot(root){
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  const s=fs.lstatSync(root);if(!s.isDirectory()||s.isSymbolicLink())throw Error('La carpeta del núcleo no puede ser un enlace.');
  if(process.platform!=='win32'&&(s.uid!==process.getuid()||(s.mode&0o077)!==0))throw Error('La carpeta del núcleo debe ser privada del usuario (0700).');
}
async function secret(root,create){
  if(create)assertRoot(root);const file=path.join(root,'clave-v1');
  for(let i=0;i<30;i++){
    try{
      const st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.size>128)throw Error('Clave del núcleo inválida.');
      if(process.platform!=='win32'&&(st.uid!==process.getuid()||(st.mode&0o077)!==0))throw Error('La clave del núcleo no es privada.');
      const key=fs.readFileSync(file,'utf8').trim();if(/^[a-f0-9]{64}$/.test(key))return key;
    }catch(e){
      if(e.code!=='ENOENT')throw e;if(!create)return null;
      try{const key=rand();fs.writeFileSync(file,key,{flag:'wx',mode:0o600});return key;}catch(err){if(err.code!=='EEXIST')throw err;}
    }
    await wait(50);
  }throw Error('No se pudo leer la clave del núcleo.');
}
async function verifySelection(sel){
  if(!sel||typeof sel.engine!=='string'||typeof sel.model!=='string'||!path.isAbsolute(sel.engine)||!path.isAbsolute(sel.model))throw Error('Selecciona el motor y el modelo local.');
  const engine=await fsp.realpath(sel.engine),model=await fsp.realpath(sel.model);
  if(path.basename(engine).toLowerCase()!==(process.platform==='win32'?'llama-server.exe':'llama-server')||!model.toLowerCase().endsWith('.gguf'))throw Error('Motor llama-server o modelo GGUF no válido.');
  const es=await fsp.stat(engine),ms=await fsp.stat(model);
  if(!es.isFile()||!es.size||!ms.isFile()||ms.size<=1024)throw Error('Archivos de IA incompletos.');
  if(sel.engineSize!=null&&(sel.engineSize!==es.size||sel.engineMtime!==es.mtimeMs)||sel.modelSize!=null&&(sel.modelSize!==ms.size||sel.modelMtime!==ms.mtimeMs))throw Error('Los archivos de IA cambiaron. Vuelve a seleccionarlos.');
  const f=await fsp.open(model,'r');try{const b=Buffer.alloc(4);const {bytesRead}=await f.read(b,0,4,0);if(bytesRead!==4||b.toString()!=='GGUF')throw Error('El modelo GGUF está incompleto o no es válido.');}finally{await f.close();}
  const options=runtimeOptions(sel.options);
  let projector='';
  if(sel.projector){
    if(typeof sel.projector!=='string'||!path.isAbsolute(sel.projector))throw Error('Proyector de visión inválido.');
    projector=await fsp.realpath(sel.projector);
    const st=await fsp.stat(projector);if(!st.isFile()||!projector.toLowerCase().endsWith('.gguf')||st.size<1024)throw Error('Proyector GGUF inválido.');
    if(sel.projectorSize!=null&&(st.size!==sel.projectorSize||st.mtimeMs!==sel.projectorMtime))throw Error('El proyector cambió.');
    const fh=await fsp.open(projector,'r');try{const b=Buffer.alloc(4);await fh.read(b,0,4,0);if(b.toString()!=='GGUF')throw Error('Proyector GGUF inválido.');}finally{await fh.close();}
  }
  const mode=sel.mode==='embedding'?'embedding':'chat';
  const sig=JSON.stringify([process.platform==='win32'?engine.toLowerCase():engine,es.size,es.mtimeMs,process.platform==='win32'?model.toLowerCase():model,ms.size,ms.mtimeMs,options,projector,mode]);
  return {engine,model,sig,options,projector,mode};
}
function bounded(v,min,max,fallback,integer=false){return typeof v==='number'&&Number.isFinite(v)&&(!integer||Number.isInteger(v))?Math.max(min,Math.min(max,v)):fallback;}
function runtimeOptions(o={}){
  o=o&&typeof o==='object'?o:{};
  return {context:bounded(o.context,2048,65536,8192,true),threads:bounded(o.threads,0,128,0,true),gpuLayers:bounded(o.gpuLayers,-1,999,-1,true),reasoning:o.reasoning===true,pooling:['mean','last','cls'].includes(o.pooling)?o.pooling:'auto'};
}
function normalizeContent(value,vision){
  if(typeof value==='string'&&value.length<=200000)return value;
  if(!vision||!Array.isArray(value)||value.length<1||value.length>8)throw Error('Contenido del mensaje no compatible.');
  return value.map(p=>{
    if(p?.type==='text'&&typeof p.text==='string'&&p.text.length<=200000)return {type:'text',text:p.text};
    const u=p?.image_url?.url;
    if(p?.type==='image_url'&&typeof u==='string'&&u.length<=8*1024*1024&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(u))return {type:'image_url',image_url:{url:u}};
    throw Error('Solo se permiten imágenes locales PNG, JPEG o WebP codificadas en base64.');
  });
}
function validChat(b,{standard=false,vision=false}={}){
  if(!b||!Array.isArray(b.messages)||b.messages.length<1||b.messages.length>40)throw Error('La solicitud debe contener mensajes válidos.');
  const modern=standard||b.nucleo_options===true;
  const messages=b.messages.map(m=>{
    if(!m||!['system','user','assistant',...(modern?['tool']:[])].includes(m.role))throw Error('Rol de mensaje inválido.');
    const n={role:m.role,content:m.content===null&&m.role==='assistant'&&modern?'':normalizeContent(m.content,modern&&vision)};
    if(modern&&m.role==='tool'){if(typeof m.tool_call_id!=='string'||m.tool_call_id.length>128)throw Error('tool_call_id inválido.');n.tool_call_id=m.tool_call_id;}
    if(modern&&m.role==='assistant'&&Array.isArray(m.tool_calls)){
      if(m.tool_calls.length>16||JSON.stringify(m.tool_calls).length>64000)throw Error('Demasiadas llamadas a herramientas.');
      n.tool_calls=m.tool_calls.map(t=>{if(t?.type!=='function'||typeof t.id!=='string'||typeof t.function?.name!=='string'||typeof t.function?.arguments!=='string')throw Error('Llamada de herramienta inválida.');return {id:t.id,type:'function',function:{name:t.function.name,arguments:t.function.arguments}};});
    }return n;
  });
  if(JSON.stringify(messages).length>MAX_BODY-4096)throw Error('La solicitud de IA es demasiado extensa.');
  const chat={model:'local',stream:b.stream===true,cache_prompt:false,temperature:modern?bounded(b.temperature,0,2,0.7):0.3,chat_template_kwargs:{enable_thinking:modern&&b.reasoning===true},messages};
  if(!modern||b.response_format?.type==='json_object')chat.response_format={type:'json_object'};
  if(modern&&b.response_format?.type==='json_schema'){
    if(!b.response_format.json_schema||JSON.stringify(b.response_format.json_schema).length>32000)throw Error('Esquema JSON no válido.');
    chat.response_format={type:'json_schema',json_schema:b.response_format.json_schema};
  }
  if(Number.isInteger(b.max_tokens)&&b.max_tokens>0)chat.max_tokens=Math.min(16384,b.max_tokens);
  if(modern){
    chat.top_p=bounded(b.top_p,0.01,1,0.95);
    if(Number.isInteger(b.seed))chat.seed=b.seed;
    if(typeof b.stop==='string'&&b.stop.length<=256)chat.stop=b.stop;
    else if(Array.isArray(b.stop)&&b.stop.length<=8&&b.stop.every(x=>typeof x==='string'&&x.length<=256))chat.stop=b.stop;
    if(Array.isArray(b.tools)&&b.tools.length){
      if(b.tools.length>24||JSON.stringify(b.tools).length>64000||b.tools.some(t=>t?.type!=='function'||!/^[A-Za-z0-9_-]{1,64}$/.test(t.function?.name||'')||typeof t.function.parameters!=='object'))throw Error('Definición de herramientas inválida.');
      chat.tools=b.tools.map(t=>({type:'function',function:{name:t.function.name,description:String(t.function.description||'').slice(0,4000),parameters:t.function.parameters}}));
      if(['auto','none','required'].includes(b.tool_choice))chat.tool_choice=b.tool_choice;
      else if(b.tool_choice?.type==='function'&&chat.tools.some(t=>t.function.name===b.tool_choice.function?.name))chat.tool_choice=b.tool_choice;
    }
  }
  return chat;
}
function validEmbedding(b){
 const input=typeof b?.input==='string'?[b.input]:b?.input;
 if(!Array.isArray(input)||!input.length||input.length>64||input.some(x=>typeof x!=='string'||!x.trim()||x.length>30000)||input.reduce((n,x)=>n+x.length,0)>200000)throw Error('Entradas de embeddings inválidas.');
 if(b.encoding_format&&b.encoding_format!=='float')throw Error('Solo se admite encoding_format float.');
 return {model:'local',input,encoding_format:'float',stream:false};
}
function readPrivate(root,name,max=2*1024*1024){
 try{const f=path.join(root,name),s=fs.lstatSync(f);if(!s.isFile()||s.isSymbolicLink()||s.size>max)throw Error('Configuración local inválida.');if(process.platform!=='win32'&&(s.uid!==process.getuid()||(s.mode&0o077)!==0))throw Error('Configuración local no privada.');return JSON.parse(fs.readFileSync(f,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}
}
function apiConfig(root){const d=readPrivate(root,'api-v1.json',256*1024);return d&&d.enabled===true&&Array.isArray(d.keys)?d:null;}
function publicModels(root){
 const d=readPrivate(root,'biblioteca-v1.json');return d&&Array.isArray(d.models)?d:null;
}
function publicSelection(d,id,credential,mode){
 if(!d||!d.engine)throw Error('Configura un motor y un modelo en la biblioteca.');
 const preferred=Object.hasOwn(d.profiles||{},credential.profile||'default')?d.profiles[credential.profile||'default']:null;
 const selected=!id||id==='default'||id==='local'?(preferred||d.profiles?.default):id;
 const m=d.models.find(m=>m.id===selected);
 if(!m||credential.models?.length&&!credential.models.includes(m.id))throw Error('Modelo no disponible para esta credencial.');
 if(mode==='embedding'&&m.kind!=='embedding'||mode!=='embedding'&&m.kind==='embedding')throw Error('El modelo no admite esta operación.');
 const e=d.engine;
 return {engine:e.file,model:m.file,engineSize:e.size,engineMtime:e.mtime,modelSize:m.size,modelMtime:m.mtime,projector:m.projector?.file,projectorSize:m.projector?.size,projectorMtime:m.projector?.mtime,options:{...d.runtime,...m.runtime},mode};
}
function openError(res,status,message){json(res,status,{error:{message:String(message).slice(0,500),type:status===401?'authentication_error':'invalid_request_error',code:null,param:null}});}
function freePort(){return new Promise((ok,bad)=>{const s=net.createServer();s.once('error',bad);s.listen(0,HOST,()=>{const p=s.address().port;s.close(e=>e?bad(e):ok(p));});});}
function json(res,status,data){if(res.destroyed||res.writableEnded)return;res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}
async function readBody(req){
  if(Number(req.headers['content-length']||0)>MAX_BODY)throw Error('Solicitud demasiado grande.');
  const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>MAX_BODY)throw Error('Solicitud demasiado grande.');chunks.push(c);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function alive(pid){if(!Number.isSafeInteger(pid)||pid<1)return false;try{process.kill(pid,0);return true;}catch(e){return e.code!=='ESRCH';}}
function writeMarker(root,d){
  const file=path.join(root,'motor-v1.json'),tmp=file+'.'+rand().slice(0,12)+'.tmp';
  try{fs.writeFileSync(tmp,JSON.stringify(d),{flag:'wx',mode:0o600});fs.renameSync(tmp,file);}finally{fs.rmSync(tmp,{force:true});}
}
function priorEngine(root){
  const f=path.join(root,'motor-v1.json');let m;
  try{m=JSON.parse(fs.readFileSync(f,'utf8'));}catch(e){if(e.code==='ENOENT')return;throw Error('El registro del motor anterior no es válido. No se iniciará otro motor.');}
  if(m.pending||alive(m.pid))throw Error('Hay un motor anterior sin cierre confirmado. Cierra llama-server en el Administrador de tareas y reinicia el núcleo. Si persiste, revisa el registro motor-v1.json de la carpeta NucleoIA.');
  fs.rmSync(f,{force:true});
}
function createEngineManager(root,{spawnImpl=spawn,fetchImpl=fetch,portImpl=freePort}={}){
  let current=null;
  async function stop(){
    const s=current;if(!s){priorEngine(root);return;}
    if(!s.done){
      const ended=await new Promise(resolve=>{
        let ended=false;const fin=ok=>{if(ended)return;ended=true;clearTimeout(timer);s.child.removeListener('exit',onExit);s.child.removeListener('error',onError);resolve(ok);};
        const onExit=()=>fin(true),onError=()=>fin(!alive(s.pid));
        const timer=setTimeout(()=>{try{s.child.kill('SIGKILL');}catch{}fin(s.done||!alive(s.pid));},8000);
        s.child.once('exit',onExit);s.child.once('error',onError);try{s.child.kill();}catch{fin(!alive(s.pid));}
      });
      if(!ended)throw Error('No se pudo confirmar el cierre del motor. No se iniciará otro.');
    }
    if(current===s){current=null;fs.rmSync(path.join(root,'motor-v1.json'),{force:true});}
  }
  async function ensure(sel,signal,report){
    signal.throwIfAborted();
    if(current&&!current.done&&current.sig===sel.sig)return current;
    await stop();priorEngine(root);
    const port=await portImpl();signal.throwIfAborted();
    const token=rand(),env={...process.env};for(const k of Object.keys(env))if(/^LLAMA_(ARG_|API_KEY)/i.test(k))delete env[k];
    if(process.platform!=='win32')env.LD_LIBRARY_PATH=path.dirname(sel.engine);
    report('Cargando '+path.basename(sel.model)+' en el motor compartido');
    writeMarker(root,{pending:true,broker:process.pid});
    let child;
    const opt=sel.options||runtimeOptions(),args=['-m',sel.model,'--host',HOST,'--port',String(port),'-c',String(opt.context),'--parallel','1','--jinja','--api-key',token];
    if(!opt.reasoning)args.push('--reasoning-budget','0');
    if(opt.threads)args.push('-t',String(opt.threads));if(opt.gpuLayers>=0)args.push('-ngl',String(opt.gpuLayers));
    if(sel.mode==='embedding'){args.push('--embedding');if(opt.pooling!=='auto')args.push('--pooling',opt.pooling);}
    if(sel.projector&&sel.mode!=='embedding')args.push('--mmproj',sel.projector);
    try{child=spawnImpl(sel.engine,args,{cwd:path.dirname(sel.engine),windowsHide:true,shell:false,stdio:['ignore','ignore','pipe'],env});}
    catch(e){fs.rmSync(path.join(root,'motor-v1.json'),{force:true});throw e;}
    const s={child,pid:child.pid,sig:sel.sig,model:path.basename(sel.model),mode:sel.mode,loadedAt:Date.now(),url:'http://'+HOST+':'+port,token,done:false,log:''};current=s;
    child.stderr?.on('data',d=>{s.log=(s.log+String(d)).slice(-2000);});
    child.on('error',e=>{s.done=!s.pid||!alive(s.pid);s.log=String(e.message);});
    child.on('exit',code=>{s.done=true;if(code===3221225781||code===-1073741515)s.log+=' FALTA_DLL';});
    try{
      if(child.pid)writeMarker(root,{pending:false,pid:child.pid,broker:process.pid});
      const until=Date.now()+240000;
      while(Date.now()<until){
        signal.throwIfAborted();if(s.done)throw Error(/FALTA_DLL/.test(s.log)?'Faltan bibliotecas Microsoft Visual C++ Redistributable.':'No arrancó el motor: '+s.log.slice(-280));
        try{
          const opts=()=>({headers:{Authorization:'Bearer '+token},signal:AbortSignal.any([signal,AbortSignal.timeout(2000)]),redirect:'error'});
          const h=await fetchImpl(s.url+'/health',opts());if(h.ok){await h.body?.cancel();const r=await fetchImpl(s.url+'/v1/models',opts());if(r.ok){const d=await r.json();if(Array.isArray(d.data)&&d.data.length&&!s.done)return s;}else await r.body?.cancel();}else await h.body?.cancel();
        }catch(e){signal.throwIfAborted();}
        await wait(500);
      }throw Error('El modelo no terminó de cargar. Comprueba la memoria disponible.');
    }catch(e){await stop();throw e;}
  }
  return {ensure,stop,status:()=>({running:!!current&&!current.done,model:current&&!current.done?current.model:'',enginePid:current&&!current.done?current.pid:null,loadedAt:current&&!current.done?current.loadedAt:null,mode:current&&!current.done?current.mode:null}),request:(s,chat,signal)=>fetchImpl(s.url+(s.mode==='embedding'?'/v1/embeddings':'/v1/chat/completions'),{method:'POST',headers:{Authorization:'Bearer '+s.token,'Content-Type':'application/json'},body:JSON.stringify(chat),signal,redirect:'error'})};
}
function createBroker({root,key,port=portFor(root),idleMs=IDLE,manager=null}){
  manager ||= createEngineManager(root);
  let active=false,closed=false,maintenance=null,queue=[],idle=null,stopping=null;
  const metrics={completed:0,failed:0,cancelled:0,totalMs:0,lastMs:0};
  function keepApi(){try{return !!apiConfig(root);}catch{return false;}}
  async function unloadIdle(){if(active||queue.length||maintenance||stopping)return false;stopping=manager.stop();try{await stopping;return true;}finally{stopping=null;schedule();}}
  function expire(){if(maintenance&&maintenance.until<Date.now())maintenance=null;}
  function schedule(){
    clearTimeout(idle);if(closed||active||queue.length)return;
    expire();
    idle=setTimeout(()=>{expire();if(!active&&!queue.length&&!maintenance)(keepApi()?unloadIdle():shutdown()).catch(()=>schedule());else schedule();},maintenance?Math.max(500,maintenance.until-Date.now()+100):idleMs);
  }
  async function shutdown(){
    if(active||queue.length)return false;expire();if(maintenance)return false;
    if(stopping)return stopping;
    stopping=(async()=>{await manager.stop();closed=true;clearTimeout(idle);await new Promise(ok=>{server.close(ok);server.closeAllConnections?.();});return true;})();
    try{return await stopping;}finally{stopping=null;}
  }
  async function processJob(j){
    const {res,ctl,sel,chat}=j,stream=chat.stream;
    const started=Date.now();let success=false;
    let phase='En cola para el motor compartido',heartbeat=null;
    const report=t=>{phase=t;if(stream&&!res.destroyed&&!res.writableEnded)res.write(j.standard?': '+t.replace(/[\r\n]/g,' ')+'\n\n':'data: '+JSON.stringify({nucleo:t})+'\n\n');};
    j.report=report;
    try{
      if(ctl.signal.aborted)return;
      if(stream&&!res.headersSent)res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','X-Accel-Buffering':'no'});
      report('Comprobando el modelo local');
      if(stream)heartbeat=setInterval(()=>report(phase),2000);
      const resolved=await verifySelection(sel),s=await manager.ensure(resolved,ctl.signal,report);
      clearInterval(heartbeat);report('Motor listo · esperando el primer texto');
      const r=await manager.request(s,chat,ctl.signal);
      if(!r.ok){const msg=(await r.text()).slice(0,400);throw Error('Motor local HTTP '+r.status+': '+msg);}
      if(!stream)res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      let n=0;for await(const chunk of r.body){if(ctl.signal.aborted)break;n+=chunk.length;if(n>4*1024*1024)throw Error('Respuesta demasiado grande.');if(!res.write(Buffer.from(chunk)))await new Promise(ok=>{const finish=()=>{res.removeListener('drain',finish);res.removeListener('close',finish);ok();};res.once('drain',finish);res.once('close',finish);});}
      if(!res.destroyed&&!res.writableEnded){res.end();success=true;}
    }catch(e){
      if(!res.destroyed&&!res.writableEnded){if(stream&&res.headersSent){res.write('data: '+JSON.stringify({error:{message:String(e.message||e).slice(0,500)}})+'\n\n');res.end();}else if(!res.headersSent)(j.standard?openError(res,409,e.message||e):json(res,409,{error:String(e.message||e).slice(0,500)}));else res.destroy();}
    }finally{clearInterval(heartbeat);const ms=Date.now()-started;metrics.lastMs=ms;metrics.totalMs+=ms;if(ctl.signal.aborted)metrics.cancelled++;else if(success)metrics.completed++;else metrics.failed++;}
  }
  async function pump(){
    if(active||closed||stopping)return;expire();if(maintenance)return;
    const j=queue.shift();if(!j){schedule();return;}
    clearTimeout(idle);active=true;clearInterval(j.waiting);
    try{await processJob(j);}finally{active=false;j.cleanup();pump().catch(()=>schedule());}
  }
  async function handle(req,res){
    if(req.socket.remoteAddress!==HOST||req.headers.host!==HOST+':'+port||req.headers.origin){json(res,403,{error:'Solo conexiones locales autorizadas.'});return;}
    const u=new URL(req.url,'http://'+HOST);
    if(req.method==='GET'&&u.pathname==='/proof'){
      const nonce=u.searchParams.get('nonce');if(!/^[a-f0-9]{64}$/.test(nonce||'')){json(res,400,{error:'Solicitud no válida.'});return;}
      json(res,200,{protocol:PROTOCOL,features:FEATURES,proof:proof(key,nonce)});return;
    }
    const standard=u.pathname.startsWith('/v1/');
    let credential=null,library=null;
    if(standard){
      const conf=apiConfig(root),token=String(req.headers.authorization||'').replace(/^Bearer /,'');
      if(conf&&/^nia_[a-f0-9]{64}$/.test(token))credential=conf.keys.find(k=>!k.revoked&&equal(k.hash,digest(token)));
      if(!credential){openError(res,401,'Credencial de API inválida o API desactivada.');return;}
      library=publicModels(root);
      if(req.method==='GET'&&u.pathname==='/v1/models'){
        const models=(library?.models||[]).filter(m=>!credential.models?.length||credential.models.includes(m.id));
        json(res,200,{object:'list',data:models.map(m=>({id:m.id,object:'model',created:0,owned_by:'local',name:m.name,kind:m.kind||'chat'}))});return;
      }
      if(req.method!=='POST'||!['/v1/chat/completions','/v1/embeddings'].includes(u.pathname)){openError(res,404,'Ruta no disponible.');return;}
    }else if(!equal(req.headers.authorization,'Bearer '+key)){json(res,401,{error:'Autorización local inválida.'});return;}
    expire();if(closed||stopping){json(res,503,{error:'El núcleo está cerrándose. Intenta de nuevo.'});return;}
    if(req.method==='GET'&&u.pathname==='/status'){json(res,200,{protocol:PROTOCOL,features:FEATURES,api:keepApi(),busy:active,queued:queue.length,maintenance:!!maintenance,pid:process.pid,metrics:{...metrics},...manager.status()});return;}
    if(req.method!=='POST'||!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')){json(res,404,{error:'Ruta no válida.'});return;}
    let b;try{b=await readBody(req);}catch(e){json(res,400,{error:e.message});return;}
    if(u.pathname==='/maintenance/start'){
      expire();if(active||queue.length||maintenance||stopping){json(res,409,{error:'La IA está siendo utilizada por otra aplicación. Termina la solicitud antes de cambiar los archivos.'});return;}
      const lease=rand();maintenance={lease,until:Date.now()+60000};
      try{await manager.stop();json(res,200,{lease});}catch(e){maintenance=null;json(res,409,{error:e.message});}schedule();return;
    }
    if(u.pathname==='/maintenance/renew'||u.pathname==='/maintenance/end'){
      if(!maintenance||!equal(b?.lease,maintenance.lease)){json(res,409,{error:'No hay una reserva de mantenimiento válida.'});return;}
      if(u.pathname.endsWith('/end'))maintenance=null;else maintenance.until=Date.now()+60000;
      json(res,200,{ok:true});schedule();return;
    }
    if(u.pathname==='/idle-stop'){
      if(active||queue.length||maintenance||stopping){json(res,200,{ok:true,stopped:false});return;}
      clearTimeout(idle);stopping=manager.stop();
      try{await stopping;closed=true;json(res,200,{ok:true,stopped:true});setTimeout(()=>{server.close();server.closeAllConnections?.();},100);}
      catch(e){json(res,409,{error:e.message});}finally{stopping=null;if(!closed)schedule();}
      return;
    }
    if(!standard&&u.pathname==='/unload'){const stopped=await unloadIdle();json(res,200,{ok:true,stopped});return;}
    if(!standard&&!['/chat','/embedding'].includes(u.pathname)){json(res,404,{error:'Ruta no válida.'});return;}
    if(maintenance){json(res,409,{error:'Otra aplicación está actualizando los archivos de IA.'});return;}
    if(queue.length>=MAX_QUEUE){json(res,429,{error:'La cola de IA está llena.'});return;}
    let chat,sel;
    try{
      const embedding=u.pathname.endsWith('/embeddings')||u.pathname==='/embedding';
      if(standard){
        if(credential.scopes&&!credential.scopes.includes(embedding?'embeddings':'chat'))throw Error('Operación no autorizada para esta credencial.');
        sel=publicSelection(library,b?.model,credential,embedding?'embedding':'chat');
        chat=embedding?validEmbedding(b):validChat(b,{standard:true,vision:!!sel.projector});
      }else{
        sel={...b.selection,mode:embedding?'embedding':'chat'};
        chat=embedding?validEmbedding(b?.chat):validChat(b?.chat,{vision:!!sel.projector});
      }
    }catch(e){if(standard)openError(res,400,e.message);else json(res,400,{error:e.message});return;}
    const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),20*60000);
    const j={res,ctl,sel,chat,standard,waiting:null,cleanup:null};
    const cancel=()=>{if(!res.writableEnded){ctl.abort();const i=queue.indexOf(j);if(i>=0){queue.splice(i,1);j.cleanup();schedule();}}};
    j.cleanup=()=>{clearTimeout(timeout);clearInterval(j.waiting);res.removeListener('close',cancel);};
    res.once('close',cancel);
    if(chat.stream){
      res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','X-Accel-Buffering':'no'});
      const report=()=>{if(!res.destroyed&&!res.writableEnded)res.write(standard?': En cola\n\n':'data: '+JSON.stringify({nucleo:'En cola para el motor compartido'})+'\n\n');};report();j.waiting=setInterval(report,2000);
    }
    queue.push(j);pump().catch(()=>schedule());
  }
  const server=http.createServer({requestTimeout:30000,headersTimeout:10000,maxHeaderSize:8192},(req,res)=>handle(req,res).catch(e=>{if(!res.headersSent)json(res,500,{error:String(e.message||e).slice(0,500)});else res.destroy();}));
  server.maxConnections=24;server.keepAliveTimeout=1000;
  return {listen:()=>new Promise((ok,bad)=>{server.once('error',bad);server.listen({host:HOST,port,exclusive:true},()=>{server.removeListener('error',bad);schedule();ok();});}),shutdown,status:()=>({pid:process.pid,active,queued:queue.length})};
}
function createClient({root,execPath=process.execPath,launch=null}){
  root=path.resolve(root);const port=portFor(root),url='http://'+HOST+':'+port;let starting=null;
  async function probe(key){
    const nonce=rand();let r;
    try{r=await fetch(url+'/proof?nonce='+nonce,{signal:AbortSignal.timeout(1200),redirect:'error'});}catch{return false;}
    if(!r.ok)throw Error('El puerto del núcleo está ocupado por otro programa.');
    const d=await r.json();if(d.protocol!==PROTOCOL||!equal(d.proof,proof(key,nonce)))throw Error('El núcleo no pudo autenticarse. No se enviaron datos.');
    return true;
  }
  async function start(key){
    if(starting)return starting;
    starting=(async()=>{
      if(await probe(key))return;
      if(launch)await launch(root);
      else{
        // Copy only this small, bundled script (never the model), verified by its content hash.
        const source=fs.readFileSync(__filename),file=path.join(root,'nucleo-v1-'+digest(source).slice(0,24)+'.js');
        try{fs.writeFileSync(file,source,{flag:'wx',mode:0o600});}catch(e){if(e.code!=='EEXIST')throw e;}
        for(let i=0;i<30;i++){if(digest(fs.readFileSync(file))===digest(source))break;if(i===29)throw Error('El archivo del núcleo no coincide con el componente instalado.');await wait(50);}
        if(fs.lstatSync(file).isSymbolicLink())throw Error('Archivo del núcleo no válido.');
        const env={...process.env,ELECTRON_RUN_AS_NODE:'1'};delete env.NODE_OPTIONS;delete env.NODE_PATH;
        const child=spawn(execPath,[file,'--nucleo',root],{detached:true,windowsHide:true,stdio:'ignore',shell:false,env});child.on('error',()=>{});child.unref();
      }
      const until=Date.now()+15000;
      while(Date.now()<until){if(await probe(key))return;await wait(150);}
      throw Error('No se pudo iniciar el Núcleo IA. Comprueba el puerto local y los archivos de instalación.');
    })();try{return await starting;}finally{starting=null;}
  }
  async function send(route,key,body,signal){
    if(!await probe(key))throw Error('El núcleo no está disponible.');
    return fetch(url+route,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal,redirect:'error'});
  }
  async function parse(r){const d=await r.json();if(!r.ok)throw Error(d.error||'El núcleo rechazó la solicitud.');return d;}
  async function ensure(signal){signal?.throwIfAborted();const key=await secret(root,true);await start(key);signal?.throwIfAborted();return key;}
  async function status(){
    const key=await secret(root,false);if(!key||!await probe(key))return {running:false,busy:false,queued:0,maintenance:false};
    return parse(await send('/status',key,undefined,AbortSignal.timeout(3000)));
  }
  async function ensureFeatures(signal){
    await ensure(signal);let s=await status();if(s.features>=FEATURES)return;
    if(s.busy||s.queued||s.maintenance)throw Error('El motor está ocupado con un cliente de protocolo anterior. Intenta cuando quede libre.');
    const r=await stopIfIdle();if(!r.stopped)throw Error('No se pudo actualizar el proceso local porque está ocupado.');
    await ensure(signal);s=await status();if(!(s.features>=FEATURES))throw Error('No se pudo iniciar la versión avanzada del motor. Cierra clientes antiguos y vuelve a intentar.');
  }
  async function chat(selection,body,signal){const key=await ensure(signal);if(body.nucleo_options===true)await ensureFeatures(signal);return send('/chat',key,{selection,chat:body},signal);}
  async function embeddings(selection,body,signal){await ensureFeatures(signal);const key=await secret(root,false);return send('/embedding',key,{selection,chat:body},signal);}
  async function unload(){const s=await status();if(!s.pid)return {stopped:false};if(!(s.features>=FEATURES))return stopIfIdle();const key=await secret(root,false);return parse(await send('/unload',key,{},AbortSignal.timeout(12000)));}
  async function stopIfIdle(){
    const key=await secret(root,false);if(!key||!await probe(key))return {stopped:false};
    const r=await parse(await send('/idle-stop',key,{},AbortSignal.timeout(12000)));if(!r.stopped)return r;
    const until=Date.now()+5000;while(Date.now()<until){if(!await probe(key))return r;await wait(100);}
    throw Error('No se pudo confirmar que el núcleo terminó.');
  }
  async function withMaintenance(fn){
    const key=await ensure(),{lease}=await parse(await send('/maintenance/start',key,{},AbortSignal.timeout(15000)));
    let lost=null;const ctl=new AbortController();const timer=setInterval(()=>{send('/maintenance/renew',key,{lease},AbortSignal.timeout(5000)).then(parse).catch(e=>{lost=e;ctl.abort();});},15000);
    try{const v=await fn(ctl.signal);if(lost)throw Error('Se perdió la reserva de mantenimiento.');return v;}
    finally{clearInterval(timer);await send('/maintenance/end',key,{lease},AbortSignal.timeout(5000)).then(parse).catch(()=>{});}
  }
  return {ensure,ensureFeatures,status,chat,embeddings,unload,stopIfIdle,withMaintenance,url:url+'/v1'};
}
if(require.main===module&&process.argv[2]==='--nucleo'){
  const root=process.argv[3];(async()=>{if(!root||!path.isAbsolute(root))throw Error('Ruta del núcleo inválida.');assertRoot(root);const key=await secret(root,false);if(!key)throw Error('Falta la autorización local.');const b=createBroker({root,key});await b.listen();process.on('SIGTERM',()=>b.shutdown().then(ok=>{if(!ok)process.exitCode=1;}).catch(()=>{process.exitCode=1;}));})().catch(e=>{if(e.code!=='EADDRINUSE')process.stderr.write(String(e.message||e));process.exitCode=e.code==='EADDRINUSE'?0:1;});
}
module.exports={createClient,createBroker,createEngineManager,sharedRoot,portFor,verifySelection,validChat,validEmbedding,runtimeOptions,secret};
