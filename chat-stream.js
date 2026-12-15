'use strict';
async function consumeSSE(response,{onText=()=>{},onState=()=>{},signal}={}){
 if(!response.ok){let d;try{d=await response.json();}catch{}throw Error(d?.error?.message||d?.error||'Motor HTTP '+response.status);}
 if(!response.body)throw Error('Respuesta vacía.');
 const decoder=new TextDecoder();let buffer='',text='',done=false,finish=null,usage=null;
 const line=l=>{
  if(!l.startsWith('data:'))return;const raw=l.slice(5).trim();
  if(raw==='[DONE]'){done=true;return;}if(!raw)return;
  let d;try{d=JSON.parse(raw);}catch{throw Error('Evento de generación inválido.');}
  if(d.error)throw Error(d.error.message||d.error);
  if(typeof d.nucleo==='string'){onState(d.nucleo);return;}
  const choice=d.choices?.[0],part=choice?.delta?.content;
  if(typeof part==='string'&&part){text+=part;if(text.length>100000)throw Error('Respuesta demasiado extensa.');onText(part);}
  if(choice?.finish_reason)finish=choice.finish_reason;if(d.usage)usage=d.usage;
 };
 for await(const chunk of response.body){signal?.throwIfAborted();buffer+=decoder.decode(chunk,{stream:true});if(buffer.length>2*1024**2)throw Error('Evento demasiado extenso.');let end;while((end=buffer.indexOf('\n'))>=0){const l=buffer.slice(0,end).replace(/\r$/,'');buffer=buffer.slice(end+1);line(l);}}
 buffer+=decoder.decode();if(buffer.trim())line(buffer);
 if(!done&&!finish)throw Error('El flujo de respuesta se interrumpió.');
 if(!text.trim())throw Error('El modelo no devolvió texto.');
 return {answer:text,truncated:finish==='length',usage};
}
module.exports={consumeSSE};
