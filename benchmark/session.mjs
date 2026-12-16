import {DatabaseSync} from 'node:sqlite'
import {examples} from '../answer-benchmark.mjs'
import {assess} from './score.mjs'
import {all,configs,hash,pilot,plan,scale,units,version} from './plan.mjs'
import {buildRequest,parseResponse} from './formats.mjs'

// A single-user, local, synthetic-only experiment. No server or shared app state.
// Reserve the configured output maximum plus 4096 input tokens for these small
// fixed text requests, including provider framing. Never retry an uncertain call.
const inputCap=4096
export function stagePlan(stage){
  if(!['pilot','remaining'].includes(stage))throw Error('Select pilot or remaining')
  const tasks=plan(stage==='pilot'?pilot:all.slice(pilot.length)).map(task=>{
    const {config,prompt}=task
    const request=buildRequest(config,prompt,config.maxOut)
    if(Buffer.byteLength(JSON.stringify(request.body))>inputCap-1024)throw Error('Oversized payload')
    return {...task,request,reserve:units(config,inputCap,config.maxOut)}
  })
  const cap=(stage==='pilot'?5:50)*scale
  const consent=hash({version,stage,cap,tasks}).slice(0,20)
  return {tasks,cap,consent}
}

export function openSession(path){
  const db=new DatabaseSync(path)
  db.exec(`PRAGMA busy_timeout=4000; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS calls (
      id TEXT PRIMARY KEY, version TEXT NOT NULL, charge INTEGER NOT NULL CHECK(charge>0),
      result TEXT
    ) STRICT;`)
  const snapshot=()=>{
    const state=db.prepare('SELECT * FROM calls ORDER BY rowid').all()
    if(state.some(r=>r.version!==version))throw Error('Plan has changed. Reconcile the previous run first.')
    return {pending:state.filter(r=>!r.result).map(r=>r.id),
      spent:state.reduce((n,r)=>n+r.charge,0),
      rows:state.filter(r=>r.result).map(r=>JSON.parse(r.result))}
  }
  const reserve=(task,cap,stage)=>{
    db.exec('BEGIN IMMEDIATE')
    try{
      const {rows,pending,spent}=snapshot()
      if(pending.length)throw Error('Pending or uncertain request. Reconcile its billing before continuing.')
      if(stage==='remaining'&&rows.length<pilot.length*configs.length)throw Error('Finish and review the pilot first.')
      const done=rows.some(r=>r.key===task.key)
      if(!done){
        if(spent+task.reserve>cap)throw Error('Budget reached. Stopped before the next request.')
        db.prepare('INSERT INTO calls(id,version,charge) VALUES (?,?,?)').run(task.key,version,task.reserve)
      }
      db.exec('COMMIT')
      return !done
    }catch(e){db.exec('ROLLBACK');throw e}
  }
  async function run(stage,approval,send){
    const {tasks,consent,cap}=stagePlan(stage)
    if(consent!==approval||typeof send!=='function')throw Error('Review the exact preview for this stage first.')
    for(const task of tasks){
      const {key,caseId,config}=task
      if(!reserve(task,cap,stage))continue
      const start=Date.now()
      try{
        const response=await send(task)
        const ms=Date.now()-start
        const {inputTokens,outputTokens,draft}=parseResponse(config,response)
        const amount=units(config,inputTokens,outputTokens)
        if(inputTokens>inputCap||outputTokens>config.maxOut||amount>task.reserve)throw Error()
        const row={key,caseId,config:config.id,model:response.model,ms,inputTokens,outputTokens,
          cost:amount/scale,...assess(examples[caseId-1],draft)}
        const {changes}=db.prepare('UPDATE calls SET charge=?,result=? WHERE id=? AND result IS NULL')
          .run(amount,JSON.stringify(row),key)
        if(changes!==1)throw Error()
      }catch{
        throw Error('Stopped at '+key+'. Cost reserved, no retry. Check provider usage before reconciliation.')
      }
    }
    return snapshot()
  }
  return {run,snapshot,close:()=>db.close()}
}
