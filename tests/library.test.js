const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {Library,modelFile}=require('../library'),{resolveModel}=require('../catalog'),{verifiedDownload,allowed}=require('../downloads');
async function fixture(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'nucleo-library-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return await fs.realpath(dir);}
test('registro sin copiar, perfiles, detección y retirada no destructiva',async t=>{
 const dir=await fixture(t),appData=path.join(dir,'app'),old=path.join(appData,'Planeador Docente','ia-local');await fs.mkdir(old,{recursive:true});
 const file=path.join(old,'local.gguf'),exe=path.join(old,process.platform==='win32'?'llama-server.exe':'llama-server');
 await fs.writeFile(file,Buffer.concat([Buffer.from('GGUF'),Buffer.alloc(4096)]));await fs.writeFile(exe,'test executable');
 const l=await new Library(path.join(dir,'central')).load(),d=await l.discover(appData);assert.equal(d.models.length,1);assert.equal(d.engines.length,1);
 const m=await l.addModel(file);await l.addModel(file);assert.equal(l.data.models.length,1);await l.setEngine(exe);await l.profile('app-cliente',m.id);await l.profile('app-otro','');
 const reload=await new Library(l.root).load();const s=await reload.selection('app-cliente');assert.equal(s.model,await fs.realpath(file));assert.equal((await reload.selection('app-otro')).model,s.model);assert.ok(Object.hasOwn(reload.data.profiles,'app-otro'));await reload.removeProfile('app-otro');assert.ok(!Object.hasOwn(reload.data.profiles,'app-otro'));await assert.rejects(reload.profile('__proto__',m.id));await reload.remove(m.id);assert.equal(reload.data.profiles['app-cliente'],'');assert.ok((await fs.stat(file)).isFile());
 const invalid=path.join(old,'invalid.gguf');await fs.writeFile(invalid,'bad');await assert.rejects(modelFile(invalid));
});
test('catálogo valida revisión y hash de fuentes públicas',async()=>{
 const m=await resolveModel('qwen3-4b',()=>{throw Error('No necesita internet');});assert.equal(m.size,2497280256);assert.match(m.url,/bc640142/);
 const d=await resolveModel('qwen-coder-7b',async()=>({id:'Qwen/Qwen2.5-Coder-7B-Instruct-GGUF',sha:'a'.repeat(40),siblings:[{rfilename:'qwen2.5-coder-7b-instruct-q4_k_m.gguf',lfs:{size:3000,sha256:'b'.repeat(64)}}]}));assert.equal(d.size,3000);
 await assert.rejects(resolveModel('qwen-coder-7b',async()=>({id:'untrusted'})));assert.equal(allowed('http://huggingface.co'),false);assert.equal(allowed('https://huggingface.co.evil.com'),false);
});
test('reanuda descarga, valida SHA y no sobrescribe',async t=>{
 const dir=await fixture(t),data=Buffer.from('GGUF'+'x'.repeat(4096)),sha=crypto.createHash('sha256').update(data).digest('hex'),spec={file:'x.gguf',size:data.length,sha,url:'https://huggingface.co/test/resolve/a/x.gguf'};
 const dest=path.join(dir,sha.slice(0,16)+'-x.gguf');await fs.writeFile(dest+'.partial',data.subarray(0,100));
 const fetcher=async(_url,o)=>{assert.equal(o.headers.Range,'bytes=100-');return new Response(data.subarray(100),{status:206,headers:{'content-range':'bytes 100-'+(data.length-1)+'/'+data.length}});};
 assert.equal(await verifiedDownload(spec,dir,{fetcher}),dest);assert.deepEqual(await fs.readFile(dest),data);
 assert.equal(await verifiedDownload(spec,dir,{fetcher:()=>{throw Error('No redescargar');}}),dest);
 await assert.rejects(verifiedDownload({...spec,file:'alterado.gguf',sha:'a'.repeat(64)},dir,{fetcher:async()=>new Response(data)}),/huella/);
});
