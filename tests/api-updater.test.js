const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {ApiConfig}=require('../api-config'),{Library}=require('../library'),{createBroker,createClient,secret,portFor,validChat,validEmbedding}=require('../nucleo-ia'),{pickRelease,newer}=require('../updater');
test('API estándar autentica claves individuales, limita modelos y respeta revocación',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nucleo-api-')),lib=await new Library(root).load(),key=await secret(root,true);
 const model=path.join(root,'test.gguf'),exe=path.join(root,process.platform==='win32'?'llama-server.exe':'llama-server');
 await fs.writeFile(model,Buffer.concat([Buffer.from('GGUF'),Buffer.alloc(2048)]));await fs.writeFile(exe,'mock');
 const m=await lib.addModel(model);await lib.setEngine(exe);
 const cfg=await new ApiConfig(root).load();await cfg.configure(true,false);const k=await cfg.issue('cliente','default',[m.id],['chat']);assert.ok(!JSON.stringify(cfg.info()).includes(k.token));
 let posted;const manager={status:()=>({running:false}),stop:async()=>{},ensure:async s=>s,request:async(_s,b)=>{posted=b;return new Response(JSON.stringify({choices:[{message:{content:'texto'}}]}));}};
 const broker=createBroker({root,key,manager,idleMs:10000});await broker.listen();t.after(async()=>{await broker.shutdown();await fs.rm(root,{recursive:true,force:true});});
 const url='http://127.0.0.1:'+portFor(root)+'/v1',headers={Authorization:'Bearer '+k.token,'Content-Type':'application/json'};
 assert.equal((await fetch(url+'/models')).status,401);
 assert.equal((await(await fetch(url+'/models',{headers})).json()).data[0].id,m.id);
 const body={model:m.id,temperature:1.2,messages:[{role:'user',content:'Hola'}]};
 const r=await fetch(url+'/chat/completions',{method:'POST',headers,body:JSON.stringify(body)});assert.equal(r.status,200);assert.equal((await r.json()).choices[0].message.content,'texto');assert.equal(posted.temperature,1.2);assert.equal(posted.response_format,undefined);
 assert.equal((await fetch(url+'/embeddings',{method:'POST',headers,body:JSON.stringify({model:m.id,input:'x'})})).status,400);
 await cfg.revoke(k.id);assert.equal((await fetch(url+'/models',{headers})).status,401);
 const client=createClient({root});assert.ok((await client.status()).features>=2);
});
test('compatibilidad anterior, restricciones de visión y herramientas',()=>{
 const msg={messages:[{role:'user',content:'x'}]};
 assert.equal(validChat(msg).response_format.type,'json_object');
 assert.equal(validChat({...msg,nucleo_options:true}).response_format,undefined);
 assert.throws(()=>validChat({nucleo_options:true,messages:[{role:'user',content:[{type:'image_url',image_url:{url:'http://127.0.0.1/private'}}]}]},{vision:true}));
 assert.equal(validChat({...msg,nucleo_options:true,tools:[{type:'function',function:{name:'consulta',parameters:{type:'object'}}}]}).tools[0].function.name,'consulta');
 assert.deepEqual(validEmbedding({input:'hola'}).input,['hola']);assert.throws(()=>validEmbedding({input:[123]}));
});
test('actualizador filtra canal, identidad y digest del instalador',()=>{
 const r={tag_name:'v0.2.0',prerelease:true,assets:[{name:'NucleoIA-Setup-0.2.0.exe',browser_download_url:'https://github.com/soydarwinruiz/nucleo-ia/releases/download/v0.2.0/NucleoIA-Setup-0.2.0.exe',size:200,digest:'sha256:'+'a'.repeat(64)}]};
 assert.equal(pickRelease([r],'0.1.1',false,false),null);assert.equal(pickRelease([r],'0.1.1',false,true).version,'0.2.0');assert.equal(pickRelease([r],'0.2.0',false,true),null);
 assert.equal(pickRelease([{...r,assets:[{...r.assets[0],digest:null}]}],'0.1.1',false,true),null);assert.equal(newer('1.10.0','1.9.0'),true);
});
