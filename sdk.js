'use strict';
// For Electron main processes. No network listener on the LAN and no token in the renderer.
// Applications can opt into the central profile without a second download or runtime.
const {Library}=require('./library');const {createClient,sharedRoot}=require('./nucleo-ia');
function createSharedAI(appData,appId,opts={}){
 const root=sharedRoot(appData),client=createClient({root,...opts});
 return {status:()=>client.status(),selection:async()=>{const l=await new Library(root).load();return l.selection(appId);},chat:async(body,signal)=>{const l=await new Library(root).load();return client.chat(await l.selection(appId),{...body,nucleo_options:true},signal);},embeddings:async(body,signal)=>{const l=await new Library(root).load();return client.embeddings(await l.selection(appId),body,signal);},stopIfIdle:()=>client.stopIfIdle()};
}
module.exports={createSharedAI};
