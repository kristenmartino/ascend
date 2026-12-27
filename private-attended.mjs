// Connect to a pre-existing attended worker. There is no creation, resume,
// navigation, keyboard, pointer, image or application command in this channel.
import {createHash} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {promptKey,validWindow} from './attended-state.mjs'

const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
export function workerIdentity(binding,sessionBinding){
  if(!hex(binding)||!hex(sessionBinding))throw Error('Missing review')
  const key=createHash('sha256').update(JSON.stringify(['ascend.worker.v1',binding,sessionBinding])).digest('hex')
  return {name:'ascend-attended-'+key.slice(0,40),tags:{mode:'ascend-attended-v1',key}}
}

export async function readAttended(command){
  try{
    const {binding,sessionBinding,promptId}=command
    const focus=promptId!==undefined
    if(Object.keys(command).sort().join()!==(focus?'binding,promptId,sessionBinding':'binding,sessionBinding')||
       focus&&!promptKey(promptId))return null
    const {name,tags}=workerIdentity(binding,sessionBinding)
    const {Sandbox}=await import('@vercel/sandbox')
    const signal=AbortSignal.timeout(8500)
    const vm=await Sandbox.get({name,resume:false,signal})
    if(vm.name!==name||vm.tags?.mode!==tags.mode||vm.tags?.key!==tags.key||
      vm.status!=='running'||vm.persistent!==false||vm.routes.length!==0||
      !Number.isSafeInteger(vm.timeout)||vm.timeout<=0||vm.timeout>900000)return null
    async function snapshot(){
      const bytes=await vm.readFileToBuffer({path:'attended.json'},{signal})
      if(!bytes||bytes.length>512)throw Error()
      const {at,expires,seq,key,view}=JSON.parse(bytes)
      const now=Date.now()
      if(key!==tags.key||!Number.isSafeInteger(seq)||seq<1||!Number.isSafeInteger(at)||
         Math.abs(now-at)>3200||!Number.isSafeInteger(expires)||expires<=now||
         expires-at>900000||!validWindow(view))throw Error()
      return {seq,expires,view}
    }
    const start=await snapshot()
    if(focus){
      if(start.view.stage!=='prompt'||start.view.promptId!==promptId)return null
      // The host consumes an opaque one-shot focus request only if the same
      // visible prompt is current. Never pass a web argument to a shell.
      const sent=await vm.runCommand({cmd:'node',args:['-e',
        "require('node:fs').writeFileSync('focus-'+process.argv[1],'',{flag:'wx'})",promptId],signal})
      if(sent.exitCode!==0)return null
    }
    for(let i=0;i<12;i++){
      await sleep(225,undefined,{signal})
      const next=await snapshot()
      if(next.seq<start.seq||next.expires!==start.expires)return null
      if(next.seq===start.seq)continue
      if(focus&&next.view.stage==='prompt'){
        if(next.view.promptId!==promptId)return null
        continue
      }
      return next.view
    }
  }catch{}
  return null
}
