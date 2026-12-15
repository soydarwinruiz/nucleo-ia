'use strict';
const $=id=>document.getElementById(id),api=window.nucleo;
let page='home',state=null,detect=null,history=[],chatBusy=false,chatModel='',loading=false,pendingRefresh=false,catalogQuery='';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const gb=n=>Number.isFinite(n)?(n/1e9).toFixed(2)+' GB':'Por consultar';
const titles={home:['Inicio','Tu centro de inteligencia artificial local'],catalog:['Catálogo','Descarga modelos gratuitos desde fuentes identificadas'],library:['Mis modelos','Conserva una única copia de cada archivo'],chat:['Chat local','Prueba el modelo sin enviar tu conversación a internet'],apps:['Aplicaciones','Asigna un perfil de modelo por programa'],settings:['Configuración','Motor, almacenamiento y recursos del equipo']};
function notify(t,error=false){$('notice').hidden=!t;$('notice').textContent=t||'';$('notice').className=error?'error':'';}
async function call(name,...args){const r=await api[name](...args);if(!r.ok)throw Error(r.error);return r.data;}
async function refresh(){if(loading){pendingRefresh=true;return;}loading=true;try{state=await call('state');$('version').textContent='Versión '+(state.version||'0.1.0');if(state.error)throw Error(state.error);if(page!=='chat'||!chatBusy&&document.activeElement?.id!=='question')draw();}catch(e){notify(e.message,true);}finally{loading=false;if(pendingRefresh){pendingRefresh=false;refresh();}}}
function btn(t,a,id='',cls='',disabled=false){return '<button class="'+esc(cls)+'" data-action="'+esc(a)+'" data-id="'+esc(id)+'" '+(disabled?'disabled':'')+'>'+esc(t)+'</button>';}
function options(selected,allowDefault=false){return (allowDefault?'<option value="">Usar modelo predeterminado</option>':'<option value="">Seleccionar modelo…</option>')+state.library.models.filter(m=>m.available).map(m=>'<option value="'+esc(m.id)+'" '+(selected===m.id?'selected':'')+'>'+esc(m.name)+'</option>').join('');}
function draw(){
 if(!state||state.error)return;
 const l=state.library,s=state.status,h=state.hardware,disabled=!!state.job,chosen=l.models.find(m=>m.id===l.profiles.default);let html='';
 $('title').textContent=titles[page][0];$('subtitle').textContent=titles[page][1];document.querySelectorAll('#nav button').forEach(b=>b.classList.toggle('active',b.dataset.view===page));
 if(page==='home'){
  html='<div class="metrics"><div class="metric"><small>Modelos registrados</small><strong>'+l.models.length+'</strong></div><div class="metric"><small>RAM total</small><strong>'+h.ram+' GB</strong></div><div class="metric"><small>Solicitudes en cola</small><strong>'+esc(s.queued||0)+'</strong></div></div><section><div class="split"><h2>Estado del núcleo</h2><span class="chip '+(s.running?'ok':'')+'">'+(s.running?'Motor cargado':s.pid?'Núcleo disponible':'En espera')+'</span></div><p>'+esc(s.error|| (s.running?'Modelo activo: '+s.model:'Arranca al generar. No necesita Tiza abierto.'))+'</p><p>Predeterminado: '+esc(chosen?.name||'Sin seleccionar')+' · Motor: '+(l.engineAvailable?'Disponible':'Por configurar')+'</p><div class="actions">'+btn('Comprobar conexión','connect','','primary')+btn('Liberar memoria si está inactivo','stop')+'</div></section><section><h2>Reutiliza tu IA existente</h2><p>Busca los archivos descargados por Tiza. Regístralos sin moverlos ni volver a descargarlos.</p><div class="actions">'+btn('Detectar IA instalada','discover','','primary',disabled)+btn('Importar GGUF','modelImport','','',disabled)+btn('Elegir motor','engineImport','','',disabled)+'</div>'+ (detect?'<div class="row"><h3>Archivos detectados</h3>'+[...detect.models,...detect.engines].map(x=>'<p class="path">'+esc(x.file)+'</p>').join('')+(!detect.models.length&&!detect.engines.length?'<p>No se encontraron archivos. Importa manualmente.</p>':btn('Registrar archivos detectados','adopt','','primary',disabled))+'</div>':'')+'</section><section><h2>Primeros pasos</h2><p>1. Registra un modelo y motor. 2. Prueba el chat local. 3. Elige un modelo para cada aplicación compatible.</p></section>';
 }else if(page==='catalog'){
  html='<section><label>Buscar por nombre o especialidad<input id="catalog-search" placeholder="Qwen, programación..." value="'+esc(catalogQuery)+'"></label><p>Los tamaños y huellas exactos se consultan al descargar. RAM orientativa. Los modelos experimentales requieren probar el chat.</p></section><div class="grid">'+state.catalog.filter(m=>(m.name+' '+m.category).toLowerCase().includes(catalogQuery.toLowerCase())).map(m=>{const installed=l.models.some(x=>x.catalogId===m.id&&x.available);return '<section><div class="split"><h3>'+esc(m.name)+'</h3><span class="chip '+(m.known?'ok':'warn')+'">'+(m.known?'Usado en Tiza':'Por validar')+'</span></div><p>'+esc(m.category)+'</p><p>'+gb(m.size)+' · RAM sugerida '+m.ram+' GB · '+esc(m.license)+'</p>'+(h.ram<m.ram?'<p>Memoria inferior a la recomendación.</p>':'')+'<div class="actions">'+btn(installed?'Verificar copia existente':'Descargar / reanudar','download',m.id,'primary',disabled)+btn('Ficha','openModelPage',m.id,'ghost')+'</div></section>';}).join('')+'</div>';
 }else if(page==='library'){
  html='<section><div class="split"><h2>Biblioteca de modelos</h2>'+btn('Importar GGUF','modelImport','','primary',disabled)+'</div><label>Modelo predeterminado<select id="default-model">'+options(l.profiles.default)+'</select></label><p>Retirar una referencia no elimina sus archivos.</p></section>'+ (l.models.length?l.models.map(m=>'<section><div class="split"><h3>'+esc(m.name)+'</h3><span class="chip '+(m.available?'ok':'warn')+'">'+(m.available?'Disponible':'Archivo cambió o no disponible')+'</span></div><p>'+esc(m.origin)+' · '+gb(m.size)+' · '+(m.sha?'SHA-256 registrado':'Referencia local')+'</p><div class="path">'+esc(m.file)+'</div><div class="actions">'+btn('Probar en chat','testChat',m.id,'primary',!m.available)+btn('Retirar','remove',m.id,'',disabled)+(m.managed?btn('Borrar archivo','delete',m.id,'danger',disabled):'')+'</div></section>').join(''):'<div class="empty">Todavía no hay modelos.</div>');
 }else if(page==='chat'){
  if(!l.models.some(m=>m.id===chatModel&&m.available))chatModel=l.profiles.default||'';
  html='<section><div class="split"><h2>Conversación de prueba</h2>'+btn('Nueva conversación','clearChat','','ghost',chatBusy)+'</div><label>Modelo<select id="chat-model" '+(chatBusy?'disabled':'')+'>'+options(chatModel)+'</select></label><div class="chatlog" id="chatlog">'+(history.length?history.map(m=>'<div class="message '+(m.role==='user'?'user':'')+'"><b>'+(m.role==='user'?'Tú':'Núcleo IA')+'</b>'+esc(m.content)+'</div>').join(''):'<div class="empty">Escribe una pregunta para comprobar el modelo.</div>')+'</div><textarea id="question" maxlength="12000" placeholder="Escribe tu pregunta…" '+(chatBusy?'disabled':'')+'></textarea><div class="actions">'+btn(chatBusy?'Generando…':'Enviar','sendChat','','primary',chatBusy)+btn('Cancelar','cancelChat','','ghost',!chatBusy)+'</div><p>La conversación no se guarda en disco. Si otro programa usa el motor, tu solicitud espera.</p></section>';
 }else if(page==='apps'){
  html='<section><h2>Perfiles de modelos</h2><p>Las versiones actuales de Tiza y Trazo comparten el proceso, pero conservan su selección propia hasta integrar el SDK central.</p>'+[['tiza','Tiza'],['trazo','Trazo'],['creativa','Creativa']].map(([id,name])=>'<label>'+name+'<select data-profile="'+id+'">'+options(l.profiles[id],true)+'</select></label>').join('')+'<label>Nueva aplicación<input id="app-name" placeholder="Identificador"></label><div class="actions">'+btn('Añadir perfil','addProfile','','primary',disabled)+'</div>'+Object.keys(l.profiles).filter(k=>k.startsWith('app-')).map(k=>'<label>'+esc(k.slice(4))+'<select data-profile="'+esc(k)+'">'+options(l.profiles[k],true)+'</select></label>').join('')+'</section><section><h2>Conexión local</h2><p>Protocolo v1 · loopback autenticado · una generación a la vez. Aplicaciones de confianza del mismo usuario.</p></section>';
 }else{
  html='<section><h2>Motor llama.cpp</h2><p>'+ (l.engineAvailable?'Motor disponible':'Selecciona o descarga un motor compatible')+'</p><div class="path">'+esc(l.engine?.file||'Sin seleccionar')+'</div><div class="actions">'+btn('Elegir motor existente','engineImport','','primary',disabled)+btn('Descargar motor CPU Windows x64','engineDownload','','',disabled||h.arch!=='x64')+'</div></section><section><h2>Almacenamiento</h2><div class="path">'+esc(l.downloadDir)+'</div><p>Espacio disponible: '+gb(h.disk)+'</p>'+btn('Cambiar carpeta de nuevas descargas','folder','','',disabled)+'<p>Cambiar la carpeta no mueve los modelos existentes.</p></section><section><h2>Hardware</h2><p>'+esc(h.cpu)+' · '+h.cores+' hilos lógicos · '+esc(h.arch)+'</p><p>'+h.ram+' GB RAM total · '+h.freeRam+' GB RAM libre</p><p>GPU y VRAM específicas: pendientes.</p></section>';
 }
 $('content').innerHTML=html;const log=$('chatlog');if(log)log.scrollTop=log.scrollHeight;
}
$('nav').addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(b){page=b.dataset.view;draw();}});
$('refresh').onclick=()=>refresh();$('pause').onclick=async()=>{try{await call('pause');}catch(e){notify(e.message,true);}};
$('content').addEventListener('input',e=>{if(e.target.id==='catalog-search'){const start=e.target.selectionStart;catalogQuery=e.target.value;draw();$('catalog-search').focus();$('catalog-search').setSelectionRange(start,start);}});
$('content').addEventListener('change',async e=>{try{const x=e.target;if(x.id==='default-model'){await call('profile','default',x.value);await refresh();}else if(x.dataset.profile){await call('profile',x.dataset.profile,x.value);await refresh();}else if(x.id==='chat-model'){chatModel=x.value;history=[];draw();}}catch(err){notify(err.message,true);}});
$('content').addEventListener('click',async e=>{
 const b=e.target.closest('[data-action]');if(!b)return;const a=b.dataset.action,id=b.dataset.id;
 try{
  if(a==='discover'){b.disabled=true;detect=await call('discover');draw();return;}
  if(a==='adopt'){b.disabled=true;if(await call('adopt')){detect=null;notify('Archivos registrados sin copiar ni descargar.');}await refresh();return;}
  if(a==='testChat'){if(chatBusy)return notify('Hay una conversación en curso.');chatModel=id;history=[];page='chat';draw();return;}
  if(a==='clearChat'){if(!chatBusy){history=[];draw();}return;}
  if(a==='addProfile'){const n=$('app-name').value.trim();if(!/^[a-zA-Z0-9_-]{1,60}$/.test(n))throw Error('Usa un identificador válido.');if(!state.library.profiles.default)throw Error('Primero selecciona un modelo predeterminado.');await call('profile','app-'+n,state.library.profiles.default);await refresh();return;}
  if(a==='sendChat'){
   if(chatBusy)return;const q=$('question').value.trim();chatModel=$('chat-model').value;if(!q||!chatModel)throw Error('Selecciona un modelo y escribe tu pregunta.');
   history.push({role:'user',content:q});history=history.slice(-17);chatBusy=true;draw();
   try{const r=await call('chat',chatModel,history);history.push({role:'assistant',content:r.answer});if(r.truncated)notify('Respuesta truncada por el límite de longitud.');}
   catch(err){notify(err.message,true);}finally{chatBusy=false;draw();}return;
  }
  if(a==='cancelChat'){await call('cancelChat');return;}
  b.disabled=true;
  if(a==='remove'||a==='delete'){if(await call('remove',id,a==='delete'))notify('Biblioteca actualizada.');}
  else if(a==='download'||a==='engineDownload'){const r=await call(a,...(a==='download'?[id]:[]));if(r?.started){$('progress').hidden=false;$('progress-title').textContent='Preparando descarga';$('bar').value=0;}}
  else if(a==='openModelPage')await call(a,id);
  else if(a==='connect'){await call(a);notify('Núcleo disponible. El modelo se carga al generar.');}
  else if(a==='stop'){const r=await call(a);notify(r.stopped?'Memoria liberada.':'No hay motor activo o está ocupado.');}
  else await call(a);
  await refresh();if(b.isConnected)b.disabled=false;
 }catch(err){notify(err.message,true);if(b.isConnected)b.disabled=false;}
});
api.onProgress(d=>{$('progress').hidden=false;$('progress-title').textContent=d.phase;$('bar').value=d.total?Math.min(100,100*d.done/d.total):0;$('progress-text').textContent=gb(d.done)+' / '+gb(d.total);});
api.onFinished(d=>{$('progress').hidden=true;notify(d.ok?'Operación completada y archivo registrado.':d.error,!d.ok);});
api.onChanged(()=>refresh());refresh();
