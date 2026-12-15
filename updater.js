'use strict';
// Official GitHub releases only. Downloads are verified twice; no downloaded script is executed.
const fs=require('node:fs/promises'),path=require('node:path');
const {verifiedDownload,shaFile,request}=require('./downloads');
const {read,write}=require('./api-config');
const REPO='soydarwinruiz/nucleo-ia',PAGE='https://github.com/'+REPO+'/releases',API='https://api.github.com/repos/'+REPO+'/releases?per_page=30';
const parse=v=>/^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(v))?.slice(1).map(Number)||null;
function newer(a,b){const x=parse(a),y=parse(b);if(!x||!y)return false;for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false;}
function pickRelease(list,current,portable,pilot){
 if(!Array.isArray(list))throw Error('Respuesta de versiones inválida.');
 const found=[];
 for(const r of list){
  if(!r||r.draft||r.prerelease&&!pilot||!newer(r.tag_name,current)||!Array.isArray(r.assets))continue;
  const version=parse(r.tag_name).join('.'),tag='v'+version,file='NucleoIA-'+(portable?'Portable':'Setup')+'-'+version+'.exe';
  if(r.tag_name!==tag)continue;
  const url=PAGE+'/download/'+tag+'/'+file,a=r.assets.find(x=>x.name===file&&x.browser_download_url===url&&Number.isSafeInteger(x.size)&&x.size>0&&x.size<=1024**3&&/^sha256:[a-f0-9]{64}$/i.test(x.digest||''));
  if(a)found.push({version,tag,file,url,size:a.size,sha:a.digest.slice(7).toLowerCase(),prerelease:!!r.prerelease,assetId:a.id});
 }
 return found.sort((a,b)=>newer(a.version,b.version)?-1:newer(b.version,a.version)?1:0)[0]||null;
}
function createUpdater({root,current,portable,supported,notify=()=>{},fetcher=fetch}){
 let prefs={automatic:true,download:true,pilot:parse(current)?.[0]===0,installOnExit:!portable},candidate=null,ready=null,working=false,ctl=null;
 let state={current,portable,supported,phase:'idle',progress:0,error:''};
 const info=()=>({...state,prefs:{...prefs}});
 function report(p){state={...state,...p};notify(info());return info();}
 async function load(){prefs={...prefs,...await read(root,'actualizaciones-v1.json',{})};return info();}
 async function settings(p){prefs={automatic:p.automatic===true,download:p.download===true,pilot:p.pilot===true,installOnExit:!portable&&p.installOnExit===true};await write(root,'actualizaciones-v1.json',prefs);return info();}
 async function check(){
  if(working||ready||!supported)return info();working=true;report({phase:'checking',error:''});
  try{
   const r=await fetcher(API,{headers:{Accept:'application/vnd.github+json','User-Agent':'NucleoIA-Updater'},redirect:'error',signal:AbortSignal.timeout(30000)});
   if(!r.ok)throw Error('GitHub HTTP '+r.status);
   candidate=pickRelease(await r.json(),current,portable,prefs.pilot);
   return candidate?report({phase:'available',version:candidate.version,size:candidate.size,prerelease:candidate.prerelease}):report({phase:'current',version:current});
  }catch(e){return report({phase:'error',error:String(e.message||e).slice(0,350)});}finally{working=false;}
 }
 async function download(){
  if(working||ready||!candidate||!supported)return info();working=true;ctl=new AbortController();
  const a=candidate,signal=AbortSignal.any([ctl.signal,AbortSignal.timeout(30*60000)]);
  report({phase:'downloading',progress:0,error:''});
  try{
   // Use the same verified and resumable downloader as model files.
   const dir=path.join(root,'actualizaciones'),progress=d=>report({progress:Math.floor(100*d.done/d.total),phase:d.phase==='Verificando SHA-256'?'verifying':'downloading'});
   let file;
   try{file=await verifiedDownload(a,dir,{signal,fetcher,progress});}
   catch(e){signal.throwIfAborted();if(!Number.isSafeInteger(a.assetId)||a.assetId<1)throw e;
     file=await verifiedDownload({...a,url:'https://api.github.com/repos/'+REPO+'/releases/assets/'+a.assetId},dir,{signal,progress,fetcher:(url,opt)=>fetcher(url,{...opt,headers:{...opt.headers,Accept:'application/octet-stream','User-Agent':'NucleoIA-Updater'}})});
   }
   ready={...a,path:file};return report({phase:'ready',progress:100});
  }catch(e){return report({phase:ctl.signal.aborted?'available':'error',error:ctl.signal.aborted?'Descarga pausada.':String(e.message||e).replace(/https?:\/\/\S+/g,'[URL]').slice(0,350)});}
  finally{ctl=null;working=false;}
 }
 async function tick(){if(!prefs.automatic||!supported)return info();await check();if(prefs.download&&state.phase==='available')await download();return info();}
 async function verified(){
  if(!ready)throw Error('No hay una actualización verificada.');
  const st=await fs.lstat(ready.path);if(!st.isFile()||st.isSymbolicLink()||st.size!==ready.size||await shaFile(ready.path)!==ready.sha){ready=null;report({phase:'error',error:'La actualización fue alterada. No se ejecutará.'});throw Error(state.error);}
  return {...ready};
 }
 return {load,info,settings,check,download,tick,verified,cancel:()=>{ctl?.abort();return info();}};
}
module.exports={createUpdater,pickRelease,newer};
