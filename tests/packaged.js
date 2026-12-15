const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {createClient}=require('../nucleo-ia');
const {execFile}=require('node:child_process'),{promisify}=require('node:util');const run=promisify(execFile);
(async()=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'nucleo-packaged-')),exe=path.resolve(process.argv[2]),c=createClient({root:dir,execPath:exe});
 try{
  await c.ensure();const s=await c.status();assert.ok(s.pid>0);assert.equal(s.running,false);console.log('Núcleo empaquetado disponible sin descargar modelos.');
  await c.stopIfIdle();
  const profile=path.join(dir,'ui');await fs.mkdir(path.join(profile,'profile'),{recursive:true});
  try{await run(exe,['--smoke-test'],{timeout:90000,windowsHide:true,env:{...process.env,NUCLEO_SMOKE_DIR:profile}});}
  catch(e){const detail=await fs.readFile(path.join(profile,'ui-error.txt'),'utf8').catch(()=>e.message);throw Error(detail);}
  assert.equal(JSON.parse(await fs.readFile(path.join(profile,'ui-ok.json'),'utf8')).ok,true);
  console.log('Interfaz empaquetada: Inicio, Catálogo y Biblioteca funcionan.');
 }
 finally{await c.stopIfIdle().catch(()=>{});await fs.rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
