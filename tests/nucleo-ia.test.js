const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {createClient,createBroker,secret,portFor,validChat}=require('../nucleo-ia');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test('dos clientes comparten una instancia, cola, cancelación y mantenimiento',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'nucleo-test-'));const key=await secret(root,true);
  const exe=path.join(root,process.platform==='win32'?'llama-server.exe':'llama-server'),model=path.join(root,'test.gguf');
  await fs.writeFile(exe,'mock');await fs.writeFile(model,Buffer.concat([Buffer.from('GGUF'),Buffer.alloc(2048)]));
  let running=false,starts=0,parallel=0,max=0;const seen=[];
  const manager={status:()=>({running,model:'test.gguf'}),stop:async()=>{running=false;},ensure:async()=>{if(!running){running=true;starts++;}return {};},request:async(_s,b,signal)=>{
    parallel++;max=Math.max(max,parallel);seen.push(b.messages[0].content);await wait(80);parallel--;signal.throwIfAborted();
    return b.stream?new Response('data: {"choices":[{"delta":{"content":"{}"}}]}\n\ndata: [DONE]\n\n'):new Response(JSON.stringify({choices:[{message:{content:'{}'}}]}));
  }};
  const broker=createBroker({root,key,manager,idleMs:5000});await broker.listen();
  t.after(async()=>{await broker.shutdown();await fs.rm(root,{recursive:true,force:true});});
  const a=createClient({root}),b=createClient({root}),sel={engine:exe,model};
  const chat=text=>({messages:[{role:'user',content:text}],stream:false});
  const responses=await Promise.all([a.chat(sel,chat('Cliente A')),b.chat(sel,chat('Cliente B'))]);await Promise.all(responses.map(r=>r.json()));
  assert.equal(starts,1);assert.equal(max,1);assert.equal(seen.length,2);
  assert.equal((await a.status()).running,true);
  const forged=await fetch('http://127.0.0.1:'+portFor(root)+'/status');assert.equal(forged.status,401);
  const c=new AbortController(),first=a.chat(sel,chat('larga')),queued=b.chat(sel,chat('cancelada'),c.signal);await wait(15);c.abort();await assert.rejects(queued);await (await first).json();
  const stream=await a.chat(sel,{...chat('SSE'),stream:true});const events=await stream.text();assert.match(events,/nucleo/);assert.match(events,/\[DONE\]/);
  const inFlight=a.chat(sel,chat('ocupada'));for(let k=0;k<30;k++){if((await b.status()).busy)break;await wait(5);}
  await assert.rejects(b.withMaintenance(async()=>{}),/utilizada/);await (await inFlight).json();
  await a.withMaintenance(async()=>{assert.equal((await b.status()).maintenance,true);const r=await b.chat(sel,chat('bloqueada'));assert.equal(r.status,409);});
  assert.equal((await a.status()).maintenance,false);assert.equal((await a.status()).running,false);
  assert.throws(()=>validChat({messages:[{role:'tool',content:'x'}]}));
});
test('arranque independiente por dos clientes, mismo PID sin modelo descargado',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'nucleo-detached-'));
  const a=createClient({root}),b=createClient({root});
  t.after(async()=>{await a.stopIfIdle().catch(()=>{});await wait(200);await fs.rm(root,{recursive:true,force:true});});
  await Promise.all([a.ensure(),b.ensure()]);
  const [x,y]=await Promise.all([a.status(),b.status()]);assert.ok(x.pid>0);assert.equal(x.pid,y.pid);assert.equal(x.running,false);
  await a.stopIfIdle();for(let i=0;i<20;i++){if(!(await b.status()).pid)break;await wait(100);}
  assert.equal((await b.status()).running,false);
});
