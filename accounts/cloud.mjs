import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {sites} from './portal.mjs'
import {requireStep as need} from '../executor/observe.mjs'

export const files=('accounts/portal.mjs accounts/runtime.mjs accounts/rehearsal.mjs accounts/registration.mjs '+
 'executor/continuity.mjs executor/session.mjs executor/observe.mjs review/material.mjs posting.mjs screening.mjs us-work.mjs mail/message.mjs').split(' ')
async function privateCloud(scope,prefix,lifetime,sourcesToCopy,run){
 const hosts=sites(scope)
 const signal=AbortSignal.timeout(lifetime-12000)
 const {Sandbox}=await import('@vercel/sandbox')
 const retainable=scope.draftVisit===true&&scope.delivery===false&&prefix==='ascend-draft-'&&
   Number.isSafeInteger(scope.controlUntil)&&scope.controlUntil>Date.now()&&scope.controlUntil<=Date.now()+1800000
 const name=prefix+(retainable?scope.session:randomUUID())
 let retained=false
 const box=await Sandbox.create({name,image:'vercel/sandbox/node:24',region:'iad1',timeout:lifetime,
   persistent:false,ports:[],resources:{vcpus:2},networkPolicy:{allow:['archive.ubuntu.com','security.ubuntu.com']},signal})
 try{
   need(box.name===name&&box.persistent===false&&!box.routes.length&&box.status==='running'&&box.timeout<=lifetime,'setup')
   const sources='/tmp/ascend-ubuntu.list'
   const list=['archive.ubuntu.com/ubuntu/ resolute','archive.ubuntu.com/ubuntu/ resolute-updates',
     'security.ubuntu.com/ubuntu/ resolute-security'].map(s=>'deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://'+s+' main').join('\n')
   await box.writeFiles([{path:sources,content:Buffer.from(list+'\n')}],{signal})
   const repo=['-o','Dir::Etc::sourcelist='+sources,'-o','Dir::Etc::sourceparts=-']
   for(const args of [['-o','Acquire::Languages=none','-o','APT::Update::Error-Mode=any','update'],
     ['install','-y','--no-install-recommends','libsqlite3-0']]){
     need((await box.runCommand({cmd:'apt-get',args:[...repo,...args],sudo:true,signal})).exitCode===0,'setup')
   }
   await box.updateNetworkPolicy({allow:['registry.npmjs.org']},{signal})
   const setup=await box.runCommand({cmd:'npm',args:['install','--ignore-scripts','--no-audit','--no-fund',
     '--fetch-retries=1','puppeteer-core@26.1.0','@sparticuz/chromium@158.0.1'],signal})
   need(setup.exitCode===0,'setup')
   await box.writeFiles(await Promise.all(sourcesToCopy.map(async path=>({path,content:await readFile(join(process.cwd(),path))}))),{signal})
   await box.updateNetworkPolicy(hosts.length?{allow:hosts}:'deny-all',{signal})
   return await run(box,signal,retainable?()=>{retained=true}:undefined)
 }finally{
   if(!retained)await box.stop({signal:AbortSignal.timeout(6000)}).catch(()=>{throw Error('shutdown')})
 }
}

export async function isolated(scope,run){
 return privateCloud(scope,'ascend-account-',120000,files,async(box,signal)=>{
   let active,continued=false
   const finish=async cmd=>{
     const result=await cmd.wait({signal})
     need(result.exitCode===0,'setup')
     return (await result.stdout()).trim()
   }
   return await run(async payload=>{
     need(Date.now()<scope.expires,'expired')
     need(payload.scope===scope,'identity')
     // A trusted host may resume only from an independently confirmed,
     // unconsumed invitation. This path cannot issue another registration.
     if(scope.continuation){
       need(scope.mode==='register'&&payload.phase===(continued?'login':'activation'),'activation')
       continued=true
     }else if(payload.phase==='activation'){
       need(active&&payload.activation,'activation')
       const cmd=active
       active=null
       await box.writeFiles([{path:'/dev/shm/activation',content:Buffer.from(payload.activation),mode:0o600}],{signal})
       return finish(cmd)
     }
     need(!active&&(scope.continuation||['registration','login'].includes(payload.phase)),'setup')
     await box.writeFiles([{path:'/dev/shm/task.json',content:Buffer.from(JSON.stringify(payload)),mode:0o600}],{signal})
     const cmd=await box.runCommand({cmd:'node',args:['accounts/runtime.mjs'],detached:true,signal})
     if(payload.phase==='registration'){
       // Only the non-secret pending state goes back to the host. No public
       // ports. The browser waits while the host checks the matching mail.
       while(Date.now()<scope.expires){
         const status=(await box.readFileToBuffer({path:'/dev/shm/status'},{signal}))?.toString()
         if(status==='pending'){active=cmd;return status}
         if(status==='done')break
         await new Promise(done=>setTimeout(done,550))
       }
     }
     return finish(cmd)
   })
 })
}
export const draftFiles=files.filter(x=>!['accounts/runtime.mjs','accounts/rehearsal.mjs'].includes(x)).concat(
 ['accounts/draft-runtime.mjs','executor/takeover.mjs','executor/reviewed.mjs','executor/browser-stop.mjs','executor/vision.mjs','executor/prepare-session.mjs','adapters/workday-controls.mjs','adapters/workday-history.mjs','adapters/workday-draft.mjs'])

// Trusted operator entry only. Neither the scheduler nor a page may enqueue this.
export function privateDraft(scope,run){
 need(scope.mode==='login'&&scope.purpose==='draft'&&scope.approved===true&&
  scope.posting.startsWith(scope.home+'/job/')&&scope.expires>Date.now()&&scope.expires<=Date.now()+1200000,'scope')
 let lifetime=scope.delivery||scope.draftVisit?285000:1200000
 if(scope.draftVisit&&scope.controlUntil&&scope.delivery===false){
  need(Number.isSafeInteger(scope.controlUntil)&&scope.controlUntil<=Date.now()+1800000,'scope')
  lifetime=Math.min(1800000,Math.max(lifetime,scope.controlUntil-Date.now()+6000))
 }
 return privateCloud(scope,'ascend-draft-',lifetime,draftFiles,run)
}
