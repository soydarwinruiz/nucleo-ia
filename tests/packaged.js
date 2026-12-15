const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {createClient}=require('../nucleo-ia');
(async()=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'nucleo-packaged-')),c=createClient({root:dir,execPath:path.resolve(process.argv[2])});
 try{await c.ensure();const s=await c.status();assert.ok(s.pid>0);assert.equal(s.running,false);console.log('Núcleo empaquetado disponible sin descargar modelos.');}
 finally{await c.stopIfIdle().catch(()=>{});await fs.rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
