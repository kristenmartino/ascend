import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {sites} from './portal.mjs'
import {requireStep as need} from '../executor/observe.mjs'

export const files=('accounts/portal.mjs accounts/runtime.mjs accounts/rehearsal.mjs accounts/registration.mjs '+
 'executor/continuity.mjs executor/session.mjs executor/observe.mjs review/material.mjs posting.mjs screening.mjs us-work.mjs mail/message.mjs').split(' ')
export async function isolated(scope,run){
 const hosts=sites(scope)
 const signal=AbortSignal.timeout(108000)
 const {Sandbox}=await import('@vercel/sandbox')
 const name='ascend-account-'+randomUUID()
 const box=await Sandbox.create({name,image:'vercel/sandbox/node:24',region:'iad1',timeout:120000,
   persistent:false,ports:[],resources:{vcpus:2},networkPolicy:{allow:['archive.ubuntu.com','security.ubuntu.com']},signal})
 try{
   need(box.name===name&&box.persistent===false&&!box.routes.length&&box.status==='running'&&box.timeout<=120000,'setup')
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
   await box.writeFiles(await Promise.all(files.map(async path=>({path,content:await readFile(join(process.cwd(),path))}))),{signal})
   await box.updateNetworkPolicy(hosts.length?{allow:hosts}:'deny-all',{signal})
   return await run(async payload=>{
     need(Date.now()<scope.expires,'expired')
     await box.writeFiles([{path:'/dev/shm/task.json',content:Buffer.from(JSON.stringify(payload)),mode:0o600}],{signal})
     const result=await box.runCommand({cmd:'node',args:['accounts/runtime.mjs'],signal})
     need(result.exitCode===0,'setup')
     return (await result.stdout()).trim()
   })
 }finally{
   await box.stop({signal:AbortSignal.timeout(6000)}).catch(()=>{throw Error('shutdown')})
 }
}
