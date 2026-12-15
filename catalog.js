'use strict';
// Only curated repositories and exact single-file GGUF variants. Extra models are not marked tested.
const MODELS=[
{id:'qwen3-4b',name:'Qwen3 4B',repo:'Qwen/Qwen3-4B-GGUF',file:'Qwen3-4B-Q4_K_M.gguf',rev:'bc640142c66e1fdd12af0bd68f40445458f3869b',size:2497280256,sha:'7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5',ram:8,license:'Apache-2.0',category:'General · educativo',known:true},
{id:'qwen3-8b',name:'Qwen3 8B',repo:'Qwen/Qwen3-8B-GGUF',file:'Qwen3-8B-Q4_K_M.gguf',rev:'7c41481f57cb95916b40956ab2f0b139b296d974',size:5027783488,sha:'d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785',ram:16,license:'Apache-2.0',category:'General · razonamiento',known:true},
{id:'qwen-coder-7b',name:'Qwen2.5 Coder 7B',repo:'Qwen/Qwen2.5-Coder-7B-Instruct-GGUF',file:'qwen2.5-coder-7b-instruct-q4_k_m.gguf',ram:16,license:'Apache-2.0',category:'Programación',known:false},
{id:'qwen35-4b',name:'Qwen3.5 4B',repo:'unsloth/Qwen3.5-4B-GGUF',file:'Qwen3.5-4B-Q4_K_M.gguf',ram:12,license:'Apache-2.0 (ver ficha)',category:'General · solo texto en esta versión',known:false}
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
 return {...m,rev,size,sha:sha.toLowerCase(),url:'https://huggingface.co/'+m.repo+'/resolve/'+rev+'/'+m.file};
}
module.exports={MODELS,ENGINE,resolveModel};
