'use strict';
// CPU integration, real upstream weights and the packaged Electron runtime.
// Run from CI after packaging; model downloads are SHA-256 checked and cached.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{execFile}=require('node:child_process'),{promisify}=require('node:util');
const run=promisify(execFile);
const {verifiedDownload,getJson}=require('../downloads'),{ENGINE,resolveModel}=require('../catalog'),{Library}=require('../library'),{ApiConfig}=require('../api-config'),{createClient}=require('../nucleo-ia'),{consumeSSE}=require('../chat-stream');
const chatModel={file:'Qwen3-0.6B-Q8_0.gguf',size:639446688,sha:'9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031',url:'https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/23749fefcc72300e3a2ad315e1317431b06b590a/Qwen3-0.6B-Q8_0.gguf'};
(async()=>{
 const cache=path.resolve(process.env.NUCLEO_TEST_CACHE||'ia-test-cache'),signal=AbortSignal.timeout(15*60000);
 const zip=await verifiedDownload(ENGINE,cache,{signal}),model=await verifiedDownload(chatModel,cache,{signal});
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nucleo-real-')),folder=path.join(root,'engine'),client=createClient({root,execPath:path.resolve(process.argv[2])});
 try{
  await fs.mkdir(folder,{recursive:true});
  await run('powershell.exe',['-NoProfile','-NonInteractive','-Command','Expand-Archive -LiteralPath $env:NUCLEO_ARCHIVE -DestinationPath $env:NUCLEO_DEST -ErrorAction Stop'],{windowsHide:true,timeout:120000,env:{...process.env,NUCLEO_ARCHIVE:zip,NUCLEO_DEST:folder}});
  const {scanTree}=require('../library'),exe=(await scanTree(folder)).find(p=>path.basename(p).toLowerCase()==='llama-server.exe');assert.ok(exe,'Motor CPU oficial no encontrado.');
  const lib=await new Library(root).load();await lib.setEngine(exe);const m=await lib.addModel(model);await lib.setRuntime({context:4096,threads:4,gpuLayers:0});
  const api=await new ApiConfig(root).load();await api.configure(true,false);const credential=await api.issue('integration','default',[],['chat','embeddings']);
  await client.ensureFeatures();const selection=await lib.selection('default',m.id);
  const body={nucleo_options:true,stream:true,temperature:0,max_tokens:48,messages:[{role:'user',content:'Responde con una frase breve: el agua es necesaria para la vida.'}]};
  const result=await consumeSSE(await client.chat(selection,body,signal));assert.ok(result.answer.trim().length>0);
  const first=await client.status();assert.ok(first.enginePid&&first.running);
  const headers={Authorization:'Bearer '+credential.token,'Content-Type':'application/json'};
  const r=await fetch(client.url+'/chat/completions',{method:'POST',headers,body:JSON.stringify({model:m.id,temperature:0,max_tokens:48,messages:[{role:'user',content:'Di hola en español.'}]}),signal});
  const d=await r.json();assert.ok(r.ok,JSON.stringify(d).slice(0,500));assert.ok(d.choices?.[0]?.message?.content?.trim());
  const second=await client.status();assert.equal(first.enginePid,second.enginePid,'Los clientes deben reutilizar el mismo motor real.');
  const emSpec=await resolveModel('minilm-embedding',getJson),emFile=await verifiedDownload(emSpec,cache,{signal});
  const em=await lib.addModel(emFile,{name:emSpec.name,kind:'embedding',sha:emSpec.sha});
  em.runtime={pooling:'mean'};await lib.save();
  const er=await fetch(client.url+'/embeddings',{method:'POST',headers,body:JSON.stringify({model:em.id,input:['hello world','good morning']}),signal});
  const ed=await er.json();assert.ok(er.ok,JSON.stringify(ed).slice(0,500));assert.equal(ed.data.length,2);assert.equal(ed.data[0].embedding.length,384);assert.ok(ed.data[0].embedding.every(Number.isFinite));
  assert.ok((await client.status()).running);
  await client.unload();const idle=await client.status();assert.equal(idle.running,false);assert.ok(idle.api,'La API debe permanecer disponible sin cargar el modelo.');
  console.log('Inferencia real CPU: chat streaming, API estándar, reutilización de PID, embeddings y liberación de memoria superadas.');
 }finally{await client.stopIfIdle().catch(()=>{});await fs.rm(root,{recursive:true,force:true}).catch(()=>{});}
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
