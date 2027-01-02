import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {commandOK,uuid} from '../executor/takeover.mjs'
import {databaseGate} from './approval.mjs'

const reconnect=async opts=>(await import('@vercel/sandbox')).Sandbox.get(opts)
const inactive={state:'inactive'}
// The user supplies a draft digest. Only the private database chooses the
// sandbox, bound to the original login. Never resume or create a sandbox here.
export async function controlDraft({id,command},{owner,sid,store,channel,signal},connect=reconnect){
 if(!/^[a-f0-9]{64}$/.test(id)||!commandOK(command))return inactive
 const {revision}=await store.read()
 const gate=visit=>databaseGate(channel,owner,sid,id,revision,visit,true)
 const permission=await gate(randomUUID())('view')
 const {visit,until}=permission||{}
 if(permission?.state!=='control'||!uuid(visit)||!Number.isSafeInteger(until)||Date.now()>=until)return inactive
 const name='ascend-draft-'+visit
 const box=await connect({name,resume:false,signal})
 if(box.name!==name||box.status!=='running'||box.persistent!==false||box.routes.length||Date.now()>=until)return inactive
 const req=randomUUID(),path='/dev/shm/'
 if(command.type==='close'){
   if((await gate(visit)('end-view'))?.state!=='closed')return inactive
   await box.stop({signal:AbortSignal.timeout(9000)})
   return {state:'closed'}
 }
 await box.writeFiles([{path:path+'cmd-'+req,content:Buffer.from(JSON.stringify(command)),mode:0o600}],{signal})
 const limit=Math.min(until,Date.now()+8500)
 while(!signal.aborted&&Date.now()<limit){
   const reply=await box.readFileToBuffer({path:path+'reply-'+req},{signal})
   if(reply){
     const out=JSON.parse(reply.toString())
     if(!['returned','view'].includes(out.state)||!['assessment','instructions','review'].includes(out.stage))return inactive
     if((await gate(visit)('view'))?.visit!==visit||Date.now()>=until)return inactive
     if(command.type==='return'&&out.state==='returned')return {state:'returned',stage:out.stage,until}
     if(out.state==='view'&&uuid(out.frame)&&typeof out.image==='string'&&out.image.startsWith('/9j/')&&out.image.length<1800000)
       return {state:'view',frame:out.frame,image:out.image,accepted:out.accepted===true,stage:out.stage,until}
     return inactive
   }
   await wait(220,undefined,{signal})
 }
 return inactive
}
