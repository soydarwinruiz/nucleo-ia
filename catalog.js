'use strict';
// Only curated repositories and exact single-file GGUF variants. Extra models are not marked tested.
const MODELS=[
{id:'qwen3-4b',name:'Qwen3 4B',repo:'Qwen/Qwen3-4B-GGUF',file:'Qwen3-4B-Q4_K_M.gguf',rev:'bc640142c66e1fdd12af0bd68f40445458f3869b',size:2497280256,sha:'7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5',ram:8,license:'Apache-2.0',category:'General · educativo',known:true},
{id:'qwen3-8b',name:'Qwen3 8B',repo:'Qwen/Qwen3-8B-GGUF',file:'Qwen3-8B-Q4_K_M.gguf',rev:'7c41481f57cb95916b40956ab2f0b139b296d974',size:5027783488,sha:'d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785',ram:16,license:'Apache-2.0',category:'General · razonamiento',known:true},
{id:'qwen-coder-7b',name:'Qwen2.5 Coder 7B',repo:'Qwen/Qwen2.5-Coder-7B-Instruct-GGUF',file:'qwen2.5-coder-7b-instruct-q4_k_m.gguf',ram:16,license:'Apache-2.0',category:'Programación',known:false},
{id:'qwen35-4b',name:'Qwen3.5 4B',repo:'unsloth/Qwen3.5-4B-GGUF',file:'Qwen3.5-4B-Q4_K_M.gguf',ram:12,license:'Apache-2.0 (ver ficha)',category:'General · texto y visión con proyector compatible',known:false},
{id:'minilm-embedding',name:'all-MiniLM-L6-v2 · embeddings',repo:'Mozilla/all-MiniLM-L6-v2-GGUF',file:'all-MiniLM-L6-v2-Q8_0.gguf',expectedSha:'ff33740b2eebbd62607d00b92b5b2d72bcff62cdc742bcd506ca0e574bb8e1c3',ram:4,license:'Apache-2.0',category:'Embeddings · inglés',kind:'embedding',known:false}
];
const ENGINE={id:'llama-b12815-win-cpu',name:'llama.cpp b12815 · Windows x64 CPU',file:'llama-b12815-bin-win-cpu-x64.zip',size:25351642,sha:'8167d30d05420295ade9b9db3e73d0325aca75b72ced25c030d5dd3d7b0fde5a',url:'https://github.com/ggml-org/llama.cpp/releases/download/b12815/llama-b12815-bin-win-cpu-x64.zip'};
async function resolveModel(id,fetchJson){
 const m=MODELS.find(x=>x.id===id);if(!m)throw Error('Modelo fuera del catálogo.');
 let rev=m.rev,size=m.size,sha=m.sha;
 if(!rev){
   const d=await fetchJson('https://huggingface.co/api/models/'+m.repo+'?blobs=true');
   if(d.id!==m.repo||d.private||d.gated||!(/^[0-9a-f]{40}$/i.test(d.sha||'')))throw Error('El repositorio no es público o cambió de identidad.');
   const file=d.siblings?.find(x=>x.rfilename===m.file);rev=d.sha;size=file?.lfs?.size||file?.size;sha=file?.lfs?.sha256;
 }
 if(!Number.isSafeInteger(size)||size<1024||size>40*1024**3||!(/^[0-9a-f]{64}$/i.test(sha||'')))throw Error('La fuente no proporciona tamaño y SHA-256 verificables.');
 if(m.expectedSha&&sha.toLowerCase()!==m.expectedSha)throw Error('El archivo de la fuente cambió respecto a la huella conocida.');
 return {...m,rev,size,sha:sha.toLowerCase(),url:'https://huggingface.co/'+m.repo+'/resolve/'+rev+'/'+m.file};
}
const engineAsset=(file,size,sha)=>({file,size,sha,url:'https://github.com/ggml-org/llama.cpp/releases/download/b12815/'+file});
const ENGINES=[
 {id:'cpu',name:'CPU · Windows x64',assets:[ENGINE]},
 {id:'vulkan',name:'Vulkan · NVIDIA, AMD o Intel compatibles',assets:[engineAsset('llama-b12815-bin-win-vulkan-x64.zip',39329185,'0086709a0ff5334d3a73cccd7f80afef9ec6f7b429ef985b25b38215b12973d0')]},
 {id:'cuda',name:'CUDA 12.4 · NVIDIA compatible',assets:[engineAsset('llama-b12815-bin-win-cuda-12.4-x64.zip',370231708,'f3bcfedcdff52d409a4e5963c1057f4c39e930219009d1c931659bf4d8cead24'),engineAsset('cudart-llama-bin-win-cuda-12.4-x64.zip',391443627,'8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6')]}
];
const REPO=/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
function validRepo(repo){return typeof repo==='string'&&REPO.test(repo)&&!repo.includes('..');}
async function searchCatalog(q,fetchJson){
 q=typeof q==='string'?q.trim().slice(0,100):'';
 if(q.length<2)throw Error('Escribe al menos dos caracteres.');
 const rows=await fetchJson('https://huggingface.co/api/models?filter=gguf&search='+encodeURIComponent(q)+'&sort=downloads&direction=-1&limit=30');
 if(!Array.isArray(rows))throw Error('El catálogo no respondió con modelos.');
 return rows.filter(x=>validRepo(x.id)&&!x.private&&!x.gated).slice(0,30).map(x=>({repo:x.id,downloads:Number(x.downloads)||0,likes:Number(x.likes)||0,task:String(x.pipeline_tag||'').slice(0,80)}));
}
async function inspectRepo(repo,fetchJson){
 if(!validRepo(repo))throw Error('Identificador de repositorio inválido.');
 const d=await fetchJson('https://huggingface.co/api/models/'+repo+'?blobs=true');
 if(d.id!==repo||d.private||d.gated||!(/^[a-f0-9]{40}$/i.test(d.sha||'')))throw Error('Solo se admiten repositorios públicos sin acceso restringido.');
 const files=(d.siblings||[]).filter(f=>typeof f.rfilename==='string'&&/^[A-Za-z0-9._-]+\.gguf$/i.test(f.rfilename)&&!/-\d{5}-of-\d{5}\.gguf$/i.test(f.rfilename)&&!/^mtp-/i.test(f.rfilename)).map(f=>({file:f.rfilename,size:f.lfs?.size||f.size,sha:f.lfs?.sha256,projector:/^mmproj/i.test(f.rfilename)})).filter(f=>Number.isSafeInteger(f.size)&&f.size>1024&&f.size<=100*1024**3&&/^[a-f0-9]{64}$/i.test(f.sha||'')).slice(0,150);
 if(!files.length)throw Error('No se encontraron GGUF individuales con tamaño y SHA-256 verificables.');
 return {repo,rev:d.sha,license:String(d.cardData?.license||d.tags?.find(t=>t.startsWith('license:'))?.slice(8)||'Sin licencia indicada; consulta la ficha').slice(0,200),task:String(d.pipeline_tag||''),files};
}
function externalSpec(info,file){
 const v=info?.files?.find(x=>x.file===file);
 if(!v||!validRepo(info.repo)||!/^[a-f0-9]{40}$/i.test(info.rev))throw Error('Variante fuera de la ficha consultada.');
 return {...v,sha:v.sha.toLowerCase(),repo:info.repo,rev:info.rev,name:info.repo.split('/')[1]+' · '+file.replace(/\.gguf$/i,''),license:info.license,url:'https://huggingface.co/'+info.repo+'/resolve/'+info.rev+'/'+encodeURIComponent(file)};
}
module.exports={MODELS,ENGINE,ENGINES,resolveModel,searchCatalog,inspectRepo,externalSpec};
