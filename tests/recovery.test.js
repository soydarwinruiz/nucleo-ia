const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {Library}=require('../library'),{createUpdater}=require('../updater'),crypto=require('node:crypto');
test('recupera metadatos anteriores sin borrar modelo ni archivo corrupto',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nucleo-recovery-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const l=await new Library(root).load(),file=path.join(root,'model.gguf');await fs.writeFile(file,Buffer.concat([Buffer.from('GGUF'),Buffer.alloc(2048)]));
 const m=await l.addModel(file);await l.profile('app-prueba',m.id);await fs.writeFile(l.file,'{malformado');
 const recovered=await new Library(root).load();assert.equal(recovered.recovered,true);assert.equal(recovered.data.models[0].id,m.id);assert.ok((await fs.stat(file)).isFile());assert.ok((await fs.readdir(root)).some(n=>n.includes('.corrupt-')));
});
test('actualizador comprueba, descarga, verifica y rechaza un instalador alterado',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nucleo-update-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const data=Buffer.from('mock installer'),sha=crypto.createHash('sha256').update(data).digest('hex'),asset={id:1,name:'NucleoIA-Setup-0.9.0.exe',browser_download_url:'https://github.com/soydarwinruiz/nucleo-ia/releases/download/v0.9.0/NucleoIA-Setup-0.9.0.exe',size:data.length,digest:'sha256:'+sha};
 const u=createUpdater({root,current:'0.1.1',portable:false,supported:true,fetcher:async url=>url.includes('/releases?')?new Response(JSON.stringify([{tag_name:'v0.9.0',prerelease:true,assets:[asset]}])):new Response(data)});
 await u.load();assert.equal(u.info().prefs.automatic,true);assert.equal((await u.tick()).phase,'ready');
 const ready=await u.verified();assert.equal(ready.sha,sha);await fs.writeFile(ready.path,'alterado');await assert.rejects(u.verified(),/alterada/);
});
