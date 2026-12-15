'use strict';
const os=require('node:os'),{execFile}=require('node:child_process'),{promisify}=require('node:util');const run=promisify(execFile);
let cache=null;
async function detectHardware(){
 if(cache&&Date.now()-cache.at<60000)return {...cache.value,freeRam:Math.round(os.freemem()/1024**3*10)/10};
 const value={ram:Math.round(os.totalmem()/1024**3),freeRam:Math.round(os.freemem()/1024**3*10)/10,cpu:os.cpus()[0]?.model||'',cores:os.cpus().length,arch:os.arch(),gpu:[]};
 if(process.platform==='win32'){
  try{const r=await run('powershell.exe',['-NoProfile','-NonInteractive','-Command','Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,DriverVersion | ConvertTo-Json -Compress'],{timeout:8000,windowsHide:true,maxBuffer:128*1024});const d=JSON.parse(r.stdout);value.gpu=(Array.isArray(d)?d:[d]).filter(x=>x?.Name).map(x=>({name:String(x.Name),vram:Number(x.AdapterRAM)||null,driver:String(x.DriverVersion||''),estimated:true}));}catch{}
  try{const r=await run('nvidia-smi',['--query-gpu=name,memory.total,driver_version','--format=csv,noheader,nounits'],{timeout:5000,windowsHide:true,maxBuffer:128*1024});for(const line of r.stdout.trim().split(/\r?\n/)){const [name,mb,driver]=line.split(',').map(x=>x.trim());if(name&&Number(mb)>0){const old=value.gpu.find(g=>g.name.toLowerCase()===name.toLowerCase()),n={name,vram:Number(mb)*1024**2,driver,estimated:false};if(old)Object.assign(old,n);else value.gpu.push(n);}}}catch{}
 }
 cache={at:Date.now(),value};return value;
}
function recommendation(h){return {context:h.ram>=32?16384:h.ram>=16?8192:4096,threads:Math.max(1,Math.min(16,Math.floor(h.cores/2))),gpuLayers:h.gpu.some(g=>g.vram>=4*1024**3)?-1:0,reasoning:false};}
module.exports={detectHardware,recommendation};
