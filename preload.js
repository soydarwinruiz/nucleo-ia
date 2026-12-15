'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const allowed=['state','discover','adopt','modelImport','engineImport','folder','profile','removeProfile','remove','download','engineDownload','pause','stop','connect','openModelPage','chat','cancelChat'];
contextBridge.exposeInMainWorld('nucleo',{...Object.fromEntries(allowed.map(k=>[k,(...args)=>ipcRenderer.invoke('core:'+k,...args)])),onProgress:fn=>ipcRenderer.on('core:progress',(_e,d)=>fn(d)),onFinished:fn=>ipcRenderer.on('core:finished',(_e,d)=>fn(d)),onChanged:fn=>ipcRenderer.on('core:changed',()=>fn())});
