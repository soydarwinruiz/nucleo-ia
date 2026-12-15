'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{execFile,spawn}=require('node:child_process'),{promisify}=require('node:util');
const run=promisify(execFile);const {read,write}=require('./api-config');
async function regular(file,ext,max=Infinity){
 const real=await fs.realpath(file),s=await fs.stat(real);if(!s.isFile()||s.size<1||s.size>max||!ext.test(real))throw Error('Archivo de audio o componente no válido.');return {file:real,size:s.size,mtime:s.mtimeMs};
}
async function checked(record,ext){if(!record)throw Error('Configura primero el componente local de audio.');const v=await regular(record.file,ext);if(v.size!==record.size||v.mtime!==record.mtime)throw Error('El componente cambió. Vuelve a seleccionarlo.');return v.file;}
const whisperExe=/(?:^|[\\/])whisper-cli(?:\.exe)?$/i,piperExe=/(?:^|[\\/])piper(?:\.exe)?$/i;
class Audio{
 constructor(root){this.root=root;this.data={};}
 async load(){this.data=await read(this.root,'audio-v1.json',{});return this;}
 info(){return {...this.data};}
 async configure(kind,exe,model,config){
  if(kind==='whisper')this.data.whisper={exe:await regular(exe,whisperExe),model:await regular(model,/\.bin$/i)};
  else if(kind==='piper')this.data.piper={exe:await regular(exe,piperExe),model:await regular(model,/\.onnx$/i),config:await regular(config,/\.json$/i,1024*1024)};
  else throw Error('Motor de audio desconocido.');
  await write(this.root,'audio-v1.json',this.data);return this.info();
 }
 async transcribe(file,language,signal){
  const a=this.data.whisper,exe=await checked(a?.exe,whisperExe),model=await checked(a?.model,/\.bin$/i),input=await regular(file,/\.wav$/i,200*1024**2);
  if(!/^(auto|es|en|fr|pt|de|it)$/.test(language||''))language='auto';
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'nucleo-whisper-')),out=path.join(dir,'transcript');
  try{
   await run(exe,['-m',model,'-f',input.file,'-l',language,'-otxt','-of',out,'-nt'],{cwd:path.dirname(exe),windowsHide:true,timeout:20*60000,signal,maxBuffer:1024*1024});
   const p=out+'.txt',st=await fs.stat(p);if(st.size>1024*1024)throw Error('Transcripción demasiado extensa.');
   return (await fs.readFile(p,'utf8')).trim();
  }finally{await fs.rm(dir,{recursive:true,force:true});}
 }
 async synthesize(text,dest,signal){
  if(typeof text!=='string'||!text.trim()||text.length>16000)throw Error('Escribe hasta 16 000 caracteres.');
  const a=this.data.piper,exe=await checked(a?.exe,piperExe),model=await checked(a?.model,/\.onnx$/i),config=await checked(a?.config,/\.json$/i);
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'nucleo-piper-')),out=path.join(dir,'voz.wav');
  try{
   await new Promise((ok,bad)=>{
    const child=spawn(exe,['--model',model,'--config',config,'--output_file',out],{cwd:path.dirname(exe),windowsHide:true,shell:false,stdio:['pipe','ignore','ignore'],signal});
    const timer=setTimeout(()=>{child.kill();bad(Error('La síntesis agotó el tiempo de espera.'));},10*60000);
    child.once('error',e=>{clearTimeout(timer);bad(e);});child.once('exit',code=>{clearTimeout(timer);code===0?ok():bad(Error('El motor de voz terminó con código '+code));});
    child.stdin.on('error',()=>{});child.stdin.end(text+'\n','utf8');
   });
   const st=await fs.stat(out);if(st.size<44||st.size>200*1024**2)throw Error('El motor no creó un WAV válido.');
   signal?.throwIfAborted();await fs.copyFile(out,dest,require('node:fs').constants.COPYFILE_EXCL);return true;
  }finally{await fs.rm(dir,{recursive:true,force:true});}
 }
}
module.exports={Audio};
