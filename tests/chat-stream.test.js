const test=require('node:test'),assert=require('node:assert/strict');
const {consumeSSE}=require('../chat-stream');
test('SSE recibe texto y estado por partes, sin exponer razonamiento como respuesta',async()=>{
 const messages=['data: {"nucleo":"carga"}\n\n','data: {"choices":[{"delta":{"content":"Ho"}}]}\r\n\r\n','data: {"choices":[{"delta":{"reasoning_content":"privado"}}]}\n\n','data: {"choices":[{"delta":{"content":"la"},"finish_reason":"stop"}]}\n\n','data: [DONE]\n\n'];
 const stream=new ReadableStream({start(c){for(const m of messages)c.enqueue(new TextEncoder().encode(m));c.close();}});
 const parts=[],states=[],r=await consumeSSE(new Response(stream),{onText:x=>parts.push(x),onState:x=>states.push(x)});
 assert.equal(r.answer,'Hola');assert.deepEqual(parts,['Ho','la']);assert.deepEqual(states,['carga']);assert.equal(r.truncated,false);
 await assert.rejects(consumeSSE(new Response('data: {"error":{"message":"fallo"}}\n\n')),/fallo/);
});
