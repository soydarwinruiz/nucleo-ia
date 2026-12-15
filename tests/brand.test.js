'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const root=path.join(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p));
function checkPng(png,n){
 assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 assert.equal(png.readUInt32BE(16),n);assert.equal(png.readUInt32BE(20),n);
 let i=8,chunks=[];
 while(i<png.length){const len=png.readUInt32BE(i),type=png.toString('ascii',i+4,i+8);if(type==='IDAT')chunks.push(png.subarray(i+8,i+8+len));i+=12+len;}
 assert.equal(zlib.inflateSync(Buffer.concat(chunks)).length,n*(n+1));
}
test('marca vectorial, icono de 512 px y recurso Windows multirresolución',()=>{
 const pkg=JSON.parse(read('package.json')),html=read('index.html').toString(),svg=read('brand/logo.svg').toString();
 assert.match(svg,/viewBox="0 0 512 512"/);assert.match(html,/src="brand\/logo.svg"/);
 assert.ok(pkg.build.files.includes('brand/**/*'));assert.equal(pkg.build.win.icon,'brand/icon.ico');assert.equal(pkg.build.nsis.installerIcon,'brand/icon.ico');assert.equal(pkg.build.nsis.uninstallerIcon,'brand/icon.ico');
 checkPng(read('brand/icon.png'),512);
 const ico=read('brand/icon.ico');assert.equal(ico.readUInt16LE(2),1);assert.equal(ico.readUInt16LE(4),6);
 for(let i=0;i<6;i++){const p=6+16*i,n=ico[p]||256,size=ico.readUInt32LE(p+8),off=ico.readUInt32LE(p+12);assert.ok([256,128,64,48,32,16].includes(n));checkPng(ico.subarray(off,off+size),n);}
});
test('textos generales y perfiles sin aplicaciones predefinidas',()=>{
 const html=read('index.html').toString(),ui=read('ui.js').toString(),doc=read('README.md').toString();
 for(const text of [html,ui,doc])assert.doesNotMatch(text,/\b(?:Tiza|Trazo|Creativa|Pizarra Local|Planeador Docente)\b/i);
 assert.match(ui,/No hay perfiles personalizados/);assert.match(ui,/Motor cargado/);
});
