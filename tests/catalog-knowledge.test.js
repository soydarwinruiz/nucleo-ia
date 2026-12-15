const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {searchCatalog,inspectRepo,externalSpec,ENGINES}=require('../catalog'),{Knowledge,chunks,lexical,cosine}=require('../knowledge');
test('catálogo externo valida revisión, ruta, huella y variante',async()=>{
 const list=await searchCatalog('Qwen',async()=>[{id:'Org/Model',downloads:5},{id:'../bad/model'},{id:'Org/Gated',gated:true}]);assert.equal(list.length,1);
 const meta=await inspectRepo('Org/Model',async()=>({id:'Org/Model',sha:'a'.repeat(40),cardData:{license:'apache-2.0'},siblings:[{rfilename:'model-Q4_K_M.gguf',lfs:{size:4096,sha256:'b'.repeat(64)}},{rfilename:'../bad.gguf',lfs:{size:4096,sha256:'c'.repeat(64)}}]}));
 assert.equal(meta.files.length,1);assert.match(externalSpec(meta,'model-Q4_K_M.gguf').url,/\/resolve\/a{40}\//);assert.throws(()=>externalSpec(meta,'bad'));
 assert.equal(ENGINES.length,3);assert.ok(ENGINES.every(e=>e.assets.every(a=>a.sha.length===64)));
});
test('documentos locales, búsqueda y reranking semántico',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nucleo-docs-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const f=path.join(root,'a.txt');await fs.writeFile(f,'La fotosíntesis transforma energía solar en energía química.');
 const k=await new Knowledge(root).load();await k.add(f);await k.add(f);assert.equal(k.info().length,1);
 const ids=k.info().map(x=>x.id);assert.match((await k.retrieve('fotosintesis',ids))[0].text,/solar/);
 assert.equal((await k.retrieve('energía',ids,{embed:async texts=>texts.map(()=>[1,0])}))[0].score,1);
 assert.equal(cosine([1,0],[0,1]),0);assert.ok(chunks('a'.repeat(4000)).length>1);
 await k.remove(ids[0]);assert.equal((await new Knowledge(root).load()).info().length,0);assert.ok((await fs.stat(f)).isFile());
});
