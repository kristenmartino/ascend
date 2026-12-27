// Runs in an authorized worker only. Never imported by a web request, never
// creates an attempt. The same bridge can be tested in a temporary directory.
import {writeFile,rename,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {workerIdentity} from './private-attended.mjs'
import {validWindow} from './attended-state.mjs'

export async function hostPort({binding,sessionBinding,current,expires,signal,attended,dir=process.cwd()}){
  const {tags:{key}}=workerIdentity(binding,sessionBinding)
  const file=join(dir,'attended.json')
  const temporary=join(dir,'attended.tmp')
  if(!Number.isSafeInteger(expires)||expires>Date.now()+900000||expires<=Date.now())throw Error('Bad lifetime')
  const deadline=performance.now()+expires-Date.now()
  let seq=0,used
  const live=()=>!signal.aborted&&Date.now()<expires&&performance.now()<deadline
  const check=async()=>live()&&await current()===true&&live()
  try{
    while(await check()){
      let view=await attended({binding})
      if(!validWindow(view))break
      if(view.stage==='prompt'&&used!==view.promptId){
        const path=join(dir,'focus-'+view.promptId)
        const selected=await unlink(path).then(()=>true,e=>{if(e.code!=='ENOENT')throw e;return false})
        if(selected){
          used=view.promptId
          if(!await check())break
          view=await attended({binding,promptId:used})
          if(!validWindow(view))break
        }
      }
      if(!await check())break
      await writeFile(temporary,JSON.stringify({key,seq:++seq,at:Date.now(),expires,view}),{mode:0o600})
      if(!live())break
      await rename(temporary,file)
      await sleep(375,undefined,{signal})
    }
  }catch(e){if(!signal.aborted)throw Error('Window unavailable')}
  finally{
    await Promise.all([file,temporary].map(path=>unlink(path).catch(()=>{})))
  }
}
