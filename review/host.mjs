import {bindHistory,priorIssue} from '../history/prior.mjs'
import {rendererLayout} from '../greenhouse-packet.mjs'
import {workspacePaused} from '../submission-pause.mjs'
import {matchJob} from '../workflow.mjs'
import {hash,requireThat as need} from './material.mjs'

// One snapshot per request. Recheck the authoritative workspace revision,
// user and live login in each transaction. No client supplies these flags.
export async function readContext({owner,sid,expires,actor,store,sql,id}){
  const row=await store.read()
  const readScope=async tx=>{
    const [{scope}]=await tx`select application_review.checked(${owner}::uuid,${sid}::uuid,${id},${row.revision}::bigint) as scope`
    return scope
  }
  const fence=await sql.begin(readScope)
  const archive=await store.history()
  bindHistory(row.data,{owner,session:sid,revision:row.revision,items:archive,count:fence.count,
    complete:true,current:()=>expires>Date.now()})
  return privateContext({owner,sid,expires,actor,row,archive,fence,readScope})
}
function privateContext({owner,sid,expires,actor,row,archive,fence,readScope}){
  const {data,revision}=row
  const jobs=data.jobs
  return async function context(tx,session,id){
    need(session===sid&&expires>Date.now(),'session')
    const matches=jobs.filter(j=>j.id===id)
    need(matches.length===1,'missing')
    const job=matches[0]
    const scope=await readScope(tx)
    need(fence.generation&&scope.generation===fence.generation&&scope.count===fence.count,'history')
    need(scope.contact.email===actor&&data.applicationEmail===actor,'applicant')
    const {form,contact}=scope
    const last=job.versions?.at(-1)
    const reviewed=last?.reviewedForm
    const prior=scope.prior!==false
    const live=!job.postingInfo?.validThrough||Date.parse(job.postingInfo.validThrough)>Date.now()
    // at is the server review time of the stored layout. The browser must
    // compare the actual live form again before releasing any applicant data.
    return {owner,member:owner,session:sid,expires,revision,epoch:scope.generation,job,jobs,archive,contact,
      form:{...form,at:Date.now()},held:!scope.enabled,manual:true,workspacePaused:workspacePaused(data),
      permitted:true,live,verified:scope.recent===true,complete:true,running:scope.running,
      priorIssue:priorIssue(data,job),duplicate:matchJob(job,jobs).kind==='duplicate',receipt:scope.receipt!==false,history:prior?[{unresolved:true}]:[],
      supported:saved=>{
        const screen={at:Date.now(),digest:form.digest,letter:form.letter,answers:saved.packet.answers}
        return !!rendererLayout({url:job.url,provider:'greenhouse',screen},form.questions)&&
          (!reviewed||reviewed.digest===form.digest)&&Buffer.byteLength(JSON.stringify(saved.packet))<150000
      }}
  }
}

export function hostedTransport(send,budget){
  return async({card,check,upload,final})=>{
    const packet={...card,files:{resume:card.files.resume.toString('base64')},reviewed:true,twoStep:true}
    const unchanged=hash(packet)
    let reserved=false
    const preparing=()=>!reserved&&budget.canSend()&&hash(packet)===unchanged
    const canSend=()=>reserved&&budget.canSend()&&hash(packet)===unchanged
    const guard=Object.assign(async()=>{if(!preparing())throw Error()},{
      preparing,final:()=>{throw Error()},budget:{...budget,canSend},
      beforeFill:async()=>preparing()&&await check()&&preparing(),
      beforeUpload:async(live,refresh)=>{
        if(!preparing()||!live()||await refresh()!==true||!live()||!preparing())return false
        reserved=await upload()===true
        return reserved&&live()&&canSend()
      },
      beforeApplication:async()=>canSend()&&await final()&&canSend()
    })
    return send(packet,guard)
  }
}
