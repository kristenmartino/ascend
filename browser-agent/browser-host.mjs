import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {policy} from '../executor/vision.mjs'
import {rates} from '../routing/packet.mjs'
import {stopCode} from '../executor/browser-stop.mjs'
import {Halt,requireStep as need} from '../executor/observe.mjs'
import {privateDraft} from '../accounts/cloud.mjs'

// Only one cropped control can reach the planner. Never send a page or a
// field value. DOM checks and the final permission are independent of vision.
export function visualPlanner(host,auth,actor){
 return async (image,final)=>{
  const model='gpt-6.2-sol',id=randomUUID(),[a,b]=rates[model]
  const reserve=8192*a+512*b
  const ledger=(op,n=reserve)=>host.ledger(auth,actor,op,id,n,model)
  need(host.enabled&&host.actors.includes(actor)&&typeof image==='string'&&image.length<190000&&
    image.startsWith('iVBORw0KGgo')&&await ledger('reserve')===true,'plan')
  if(await host.ledger(auth,actor,'inspect',id,reserve,model)!=='pending')throw Error('meter')
  const raw=await host.send({model,provider:'openai'},JSON.stringify({model,store:false,max_output_tokens:512,
   instructions:policy+' On a posting, Apply and Apply Manually open the form. Continue Application and Resume Application resume an existing draft. Add Another adds an entry. Classify these as advance. Never choose final unless the image explicitly says Submit or Submit Application.',
   input:[{role:'user',content:[{type:'input_text',text:JSON.stringify({modal:false,canFinish:final,button:1})},
     {type:'input_image',image_url:'data:image/png;base64,'+image,detail:'low'}]}]}))
  const usage=raw.usage,charge=usage.input_tokens*a+usage.output_tokens*b
  need(Number.isSafeInteger(charge)&&charge>0&&charge<=reserve&&await ledger('settle',charge),'meter')
  need(raw.model===model||raw.model?.startsWith(model+'-'),'model')
  const parts=raw.output.filter(x=>x.type==='message')
  need(raw.status==='completed'&&parts.length===1&&parts[0].content.length===1,'vision')
  return JSON.parse(parts[0].content[0].text)
 }
}

export async function runBrowser({packet,scope,release,authorize,current},vision,isolate=privateDraft){
 let proof,stage='setup'
 const prepare=scope.draftVisit===true&&scope.delivery===false
 try{
  await isolate(scope,async(box,signal,retain)=>{
   const put=(name,value)=>box.writeFiles([{path:'/dev/shm/'+name,content:Buffer.from(JSON.stringify(value)),mode:0o600}],{signal})
   const get=async name=>(await box.readFileToBuffer({path:'/dev/shm/'+name},{signal}))?.toString()
   stage='login'
   const {entry,inventory}=await release()
   need(current()&&entry.owner===scope.applicant&&entry.ref===scope.account&&entry.tenant===scope.tenant&&
    entry.email===scope.mailbox&&entry.portal===scope.portal,'owner')
   stage='connection'
   await put('task.json',{scope,phase:'login',entry,inventory,packet})
   const command=await box.runCommand({cmd:'node',args:['accounts/draft-runtime.mjs'],detached:true,signal})
   for(let k=1;k<=40;k++){
    let data
    while(!(data=await get('out'+k))){
      if(prepare&&retain&&scope.controlUntil){
       const paused=await get('paused')
       if(paused){
        const handoff=JSON.parse(paused)
        need(current()&&Date.now()<scope.controlUntil&&['instructions','assessment','review'].includes(handoff.stage),'session')
        proof={...handoff,available:true}
        retain()
        return
       }
      }
      const end=await get('end')
      if(end){
       const result=JSON.parse(end)
       need((await command.wait({signal})).exitCode===0,'connection')
       if(prepare){
         need(result.handoff?.stage&&!result.receipt,stopCode(result.reason))
         proof=result.handoff
         return
       }
       need(typeof result.receipt==='string'&&/^[a-f0-9]{64}$/.test(result.receipt),stopCode(result.reason))
       proof=result.receipt
       return
      }
      need(current(),'session')
      await wait(500,undefined,{signal})
    }
    need(current(),'session')
    const {gate,images,scene}=JSON.parse(data)
    if(gate){
     stage='approval'
     need(!prepare||gate==='upload','approval')
     const allow=await authorize(gate)
     stage='connection'
     await put('in'+k,{allow})
    }else{
     need((!prepare||scene?.canFinish===false)&&images?.length===1&&typeof scene?.canFinish==='boolean','connection')
     stage='planner'
     const choice=await vision(images[0],scene.canFinish)
     need(current(),'session')
     stage='connection'
     await put('in'+k,choice)
    }
   }
  })
 }catch(error){
  if(prepare||!proof)throw new Halt(stopCode(error instanceof Halt?error.message:null,stage))
  // Verified receipt survived a cleanup error. Never discard it or resend.
  console.warn('Private browser retirement unverified')
 }
 need(proof,'connection')
 return proof
}
