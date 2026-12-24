import {useEffect,useMemo,useState} from 'react'
import {useFormChecks} from './FormAssist'
import {Questions} from './Questions'
import {Packet} from './FinalView'
import {canReviewAgain,directDraft,identity,previewDraft} from './draft-review.mjs'
import {currentProof,screenStatus,screenTime} from './screening.mjs'
import {destination} from './delivery.mjs'
import {submissionsPaused} from './submission-pause.mjs'
import s from './Workspace.module.css'

export const steps=['Materials','Employer questions','Review application']
export function ReviewSteps({tabs=steps,section,move,disabled,ready=true}:any){
  return <div className={s.tabs}>{tabs.map(t=><button key={t} disabled={disabled||(!ready&&t===steps[2])}
    aria-pressed={section===t} onClick={()=>move(t)}>{t}</button>)}</div>
}

export function useDraftFlow({original,job,data,actor,checkForm,profile}:any){
  const [renewal,setRenewal]=useState<any>(null)
  const renewing=!!renewal
  const active=!!checkForm&&(directDraft(original)||renewing)
  const forms=useFormChecks(data,checkForm,profile)
  const same=active&&(!renewing||renewal.data===data&&renewal.actor===actor&&renewal.original===original)&&identity(original)===identity(job)&&job.status!=='Closed'&&
    Boolean(original.coverLetter)===Boolean(job.coverLetter)
  const saved=active?forms.report(original):null
  const check=same?saved:null
  const reading=!!forms.reading
  const [,tick]=useState(0)
  const [rendered,setRendered]=useState(null)
  useEffect(()=>{
    if(!active||renewing)return
    // Start only for the opened draft. Never fan out across the queue.
    const timer=setTimeout(()=>void forms.inspect([original]),0)
    return ()=>clearTimeout(timer)
  },[active,original,renewing])
  useEffect(()=>{
    if(!check?.screen||check.reason)return
    const left=check.at+screenTime-Date.now()
    if(left<0)return
    const timer=setTimeout(()=>tick(n=>n+1),left+1)
    return ()=>clearTimeout(timer)
  },[check])
  const status=screenStatus(check?{...check,confirmed:true}:null)
  const review=useMemo(()=>check?.confirmed&&!reading&&same?
    previewDraft(data,original,job,check,actor):null,[data,original,job,check,actor,reading,same])
  const ready=!!review?.row&&currentProof(review.row.input.screen)&&!!status.proof
  useEffect(()=>{
    const expire=()=>{if(check?.screen&&Date.now()-check.at>=screenTime)tick(n=>n+1)}
    document.addEventListener('visibilitychange',expire)
    return ()=>document.removeEventListener('visibilitychange',expire)
  },[check])
  const edited=!!saved&&Object.keys(saved.edited||{}).some(i=>saved.edited[i]&&saved.origins?.[i]!=='Saved blank')
  const total=check?.questions?.length||0
  const message=!same?'The posting or attachments changed. Save and reopen for a fresh form check.':
    reading||!check?'Preparing questions and suggested answers from the public form…':
    check.reason||check.blocked||check.liveTitle?'The form needs attention. Review the saved materials and check the questions.':
    total?check.answers.filter(Boolean).length+' of '+total+' answers prepared. Review each suggestion before approval.':'No additional questions found.'
  return {active,renewing,beginReview:(value)=>{
    if(!canReviewAgain(original,value,actor))return false
    forms.update(original,{...value,confirmed:false})
    setRenewal({data,actor,original})
    return true
  },forms,same,check,reading,ready,review,edited,message,setRendered,rendered:ready&&rendered===review?.row,
    canPreview:!!status.proof&&!reading&&same&&!check?.liveTitle,
    confirm:()=>forms.update(original,{...check,confirmed:true}),
    invalidate:()=>{if(check?.confirmed)forms.update(original,{...check,confirmed:false})}}
}

export function DraftQuestions({flow,original,readPosting,busy}:any){
  const {forms,check,same,reading}=flow
  const row={job:original,check,target:destination(original),version:original.versions.at(-1).number}
  return <>
    <h3>Employer questions</h3>
    <p role="status">{flow.message}</p>
    {check?.reason==='expired'&&<p className={s.caution}>This form check expired. Recheck the questions before continuing.</p>}
    {same&&<Questions expanded row={row} forms={forms} readPosting={readPosting} disabled={busy||reading}
      inspect={()=>forms.inspect([original])}/>}
    {check?.blocked&&<p className={s.caution}>{check.blocked}</p>}
    {check?.screen&&!flow.canPreview&&!reading&&!check.blocked&&!check.reason&&
      <p className={s.notice}>{screenStatus({...check,confirmed:true}).issue}</p>}
    {original.answers&&<details open={!check?.screen||!!check.reason}><summary>Saved draft answers</summary>
      <p className={s.pre}>{original.answers}</p></details>}
  </>
}

export function DraftPreview({flow,data}:any){
  if(!flow.ready)return <p role="alert" className={s.caution}>{flow.review?.issue||'Recheck the form in Employer questions. No application was sent.'}</p>
  return <>
    <p className={s.notice}>Check the destination, contact details, answers and attachments. Approve only saves this version and its answers in the shared workspace. Nothing is sent.</p>
    <Packet onRendered={flow.setRendered} row={flow.review.row} paused={submissionsPaused(data)}/>
  </>
}
