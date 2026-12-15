'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{execFile}=require('node:child_process'),{promisify}=require('node:util');
const {tarExecutable,extractVerifiedArchive}=require('../archives');
const run=promisify(execFile);
test('descompresor del sistema con rutas absolutas y espacios',async t=>{
 assert.equal(tarExecutable('win32','D:\\Windows'),'D:\\Windows\\System32\\tar.exe');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nucleo archives '));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const input=path.join(root,'source'),output=path.join(root,'target');
 await fs.mkdir(input);await fs.writeFile(path.join(input,'engine-test.txt'),'Nucleo IA');
 const archive=path.join(root,process.platform==='win32'?'fixture.zip':'fixture.tar.gz');
 await run(tarExecutable(),process.platform==='win32'?['-a','-cf',archive,'-C',input,'engine-test.txt']:['-czf',archive,'-C',input,'engine-test.txt'],{windowsHide:true,timeout:30000});
 await extractVerifiedArchive(archive,output);
 assert.equal(await fs.readFile(path.join(output,'engine-test.txt'),'utf8'),'Nucleo IA');
 const bad=path.join(root,'invalid.zip');await fs.writeFile(bad,'not a zip');
 await assert.rejects(extractVerifiedArchive(bad,output),/No se pudo extraer/);
 await assert.rejects(extractVerifiedArchive('relative.zip',output),/Ruta o formato/);
});
