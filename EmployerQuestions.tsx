import PrivatePacket,{type PrivateFile} from './PrivatePacket'
import {useContext,useEffect,useId,useRef,useState} from 'react'
import {QuestionAccess, type ReviewResult, type VisibleQuestion} from './QuestionAccess'
import {draftIssue,formIssue,parsePreview,validDraft} from './question-review.mjs'
import {screenTime} from './screening.mjs'
import s from './Workspace.module.css'
import q from './EmployerQuestions.module.css'

type Props={job:any,email:string,disabled?:boolean,onDirty:(dirty:boolean)=>void,onBusy:(busy:boolean)=>void}
type Action='read'|'save'|'confirm'|'approve'
const same=(a:string[],b:string[])=>a.length===b.length&&a.every((v,i)=>v===b[i])

export default function EmployerQuestions(props:Props){
  const {job}=props
  const available=!!useContext(QuestionAccess)
  const identity=[job.id,job.versions.at(-1)?.number,job.url,job.company,job.title,job.reqId,props.email,available]
  return <Panel key={JSON.stringify(identity)} {...props}/>
}

function Panel({job,email,disabled,onDirty,onBusy}:Props){
  const access=useContext(QuestionAccess)
  const id=useId()
  const [data,setData]=useState<ReviewResult|null>(null)
  const [preview,setPreview]=useState<VisibleQuestion[]|null>(null)
  const [previous,setPrevious]=useState<Array<{label:string,value:string}>|null>(null)
  const [values,setValues]=useState<string[]>([])
  const [action,setAction]=useState<Action|null>(null)
  const [error,setError]=useState('')
  const [stale,setStale]=useState(false)
  const [until,setUntil]=useState(0)
  const [expired,setExpired]=useState(false)
  const inFlight=useRef(false)
  const serial=useRef(0)
  const version=job.versions.at(-1)?.number
  const report=data?.report
  const fields=report?.questions||[]
  const saved=data?.answers
  const dirty=!!previous||(saved?!same(values,saved):values.some(Boolean))
  const count=values.filter(v=>v.trim()).length
  const busy=!!action||!!disabled
  const issue=report?draftIssue(job,report,values,false):''
  const ready=report&&!issue&&validDraft(job,report,values,true)
  const confirmed=until>Date.now()&&!dirty&&!stale&&!issue&&!!ready
  const canSave=!busy&&!stale&&!!report&&(dirty||(!saved&&!fields.length))&&!issue
  const canConfirm=!busy&&!stale&&!!ready&&!!saved&&!dirty&&!confirmed

  useEffect(()=>{onDirty(dirty)},[dirty,onDirty])
  useEffect(()=>()=>{serial.current++;onBusy(false);onDirty(false)},[onBusy,onDirty])
  useEffect(()=>{
    if(!preview)return
    const expires=Date.now()+screenTime
    function expire(){
      if(Date.now()<expires)return
      setPreview(null)
      setError('This preview expired. Check the questions again.')
    }
    const timer=setTimeout(expire,screenTime+5)
    document.addEventListener('visibilitychange',expire)
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',expire)}
  },[preview])
  useEffect(()=>{
    if(!report)return
    function checkTime(){
      if(Date.now()>=report.at+screenTime){
        setStale(true);setUntil(0);setError('The form check expired. Recheck questions before continuing.')
      }else if(until&&Date.now()>=until){
        setExpired(true);setUntil(0)
      }
    }
    const timer=setTimeout(checkTime,Math.max(0,Math.min(report.at+screenTime,until||Infinity)-Date.now()+5))
    document.addEventListener('visibilitychange',checkTime)
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',checkTime)}
  },[report,until])

  function edit(i:number,value:string){
    if(busy||inFlight.current||stale)return
    setUntil(0);setExpired(false);setError('')
    setValues(current=>current.map((v,k)=>k===i?value:v))
  }
  async function request(next:Action,files?:PrivateFile[]){
    if(next!=='read'&&(preview||previous||!report))return
    if(next==='approve'&&(!confirmed||!files||!until||until<=Date.now()))return
    if(!access||busy||inFlight.current||(next==='save'&&!canSave)||(next==='confirm'&&!canConfirm))return
    if(next==='read'&&dirty&&!window.confirm('Recheck questions? A complete check will replace your unsaved answers.'))return
    const token=++serial.current
    inFlight.current=true
    setPreview(null)
    setAction(next);onBusy(true);setError('');setExpired(false);if(next!=='approve')setUntil(0)
    try{
      const change=next==='read'?undefined:{digest:report.digest,revision:data.revision,answers:[...values],...(files?{files,until}:{})}
      const result=await access(job.id,version,next,change)
      if(token!==serial.current)return
      const view=parsePreview(result.report)
      if(view.kind!=='other'){
        // Keep the original labels with local edits. Never align them to a new form by index.
        if(report&&dirty)setPrevious(fields.map((field,i)=>({label:field.label,value:values[i]})))
        setUntil(0);setStale(true);setData(null);setValues([])
        if(view.kind==='partial'&&result.answers===null&&result.revision===0&&result.reviewedAt===undefined){
          setPreview(view.visible)
        }else setError('The form could not be verified. Check the questions again.')
        return
      }
      const problem=formIssue(job,result.report)
      if(problem){
        if(report&&(dirty||stale||next!=='read')){
          setStale(true)
          setError(problem.replace(' No answers were saved.','')+' The answers below are from your previous check. Copy any edits you need.')
        }else{
          setData(null);setValues([]);setError(problem);setStale(false)
        }
        return
      }
      const checked=result.report
      if(!('screen' in checked)||checked.screen!==true)throw Error()
      const answers=result.answers??checked.questions.map(()=>'')
      if(!Number.isSafeInteger(result.revision)||result.revision<0||
         !validDraft(job,result.report,answers,next==='confirm'||next==='approve')||
         (change&&(checked.digest!==change.digest||!result.answers||
           !same(answers,values)||result.revision!==change.revision+(next==='save'||next==='approve'?1:0))))throw Error()
      if(next==='approve'&&!result.reviewedAt)throw Error()
      setPrevious(null);setData({...result,report:checked});setValues([...answers]);setStale(false)
      if(next==='approve'||next==='confirm')setUntil(Math.min(Date.now()+120000,checked.at+screenTime))
    }catch{
      if(token!==serial.current)return
      setStale(true);setUntil(0)
      setError(next==='read'?'Questions unavailable. Check the saved role and try again.':
        'Could not verify the '+(next==='save'?'save':next==='approve'?'approval':'confirmation')+'. Copy any edits you need, then recheck questions. Nothing was sent.')
    }finally{
      if(token===serial.current){inFlight.current=false;onBusy(false);setAction(null)}
    }
  }
  const state=stale?'Recheck required':dirty?'Unsaved changes':confirmed?'Answers confirmed':saved?'Saved · Unconfirmed':'No saved answers'
  const message=action==='save'?'Saving answers…':action==='confirm'?'Checking answers…':issue?
    'Resolve the issue above to continue.':confirmed?
    'Answers confirmed for this review. No application was sent.':expired?
    'Confirmation expired. Review your saved answers again.':dirty?'Save your changes before confirming.':
    !ready?'You can save a partial draft. Answer all questions to confirm.':
    'Confirming answers does not submit your application.'

  return <section className={q.panel} aria-label="Employer questions" aria-busy={!!action}>
    <div className={q.top}>
      <div>
        <strong>{report?count+' of '+fields.length+' answered':'Employer questions'}</strong>
        <p>Materials version {version} · {preview?'Partial preview':report?state:'Review only'}</p>
      </div>
      <button type="button" className={report?s.btn:s.primary} disabled={busy||!access} onClick={()=>request('read')}>
        {action==='read'?'Checking…':report||preview||previous?'Recheck questions':'Check questions'}
      </button>
    </div>
    {!report&&!preview&&!previous&&<p className={q.intro}>Read the employer’s required questions. Your answers and approval are private to your account. Checking the form does not send your materials.</p>}
    {(!access||error)&&<p className={q.warning} role="alert">{!access?'Question review is unavailable in this workspace.':error}</p>}
    {preview&&<section className={q.preview} aria-label="Visible questions">
      <p role="status"><strong>{preview.length} visible {preview.length===1?'question':'questions'}</strong> · More may appear after you answer. You can’t save, approve or submit this preview.</p>
      <ol>{preview.map(({label,choices},i)=><li key={i}>
        <strong>{label}</strong>
        {choices.length>0&&<ul>{choices.map(choice=><li key={choice}>{choice}</li>)}</ul>}
      </li>)}</ol>
    </section>}
    {previous&&<section className={q.previous} aria-label="Previous unsaved answers">
      <strong>Unsaved answers from your earlier check</strong>
      <p>These answers may be out of date. Copy any edits you need before leaving.</p>
      <dl>{previous.map(({label,value},i)=><div key={i}>
        <dt>{label}</dt>
        <dd>{value||<em>No answer</em>}</dd>
      </div>)}</dl>
    </section>}
    {report&&<>
      {report.reviewOnly&&<p className={q.intro}>Private review only. This form supports a US phone number. Choose the country code and both answers yourself. Optional demographic questions are omitted. Ascend cannot submit this form yet.</p>}
      <div className={q.progress} aria-hidden="true"><span style={{width:100*count/Math.max(1,fields.length)+'%'}}/></div>
      {!fields.length&&<p>No required screening questions. Save this check to review your documents.</p>}
      {data.reviewedAt&&!dirty&&!stale&&<p role="status">Private approval recorded {new Date(data.reviewedAt).toLocaleString()}. No application was sent.</p>}
      {fields.map((f,i)=>{
        const value=values[i]
        const limit=Math.min(f.limit||2500,2500)
        const common={'aria-label':f.label,value,required:true,disabled:busy||stale,autoComplete:'off',
          onChange:(e:any)=>edit(i,e.target.value)}
        return <div key={f.key} className={q.row}>
          <span className={q.index} aria-hidden="true">{i+1}</span>
          <div className={q.answer}>
            {f.kind==='radio'?<>
              <b id={id+'-label-'+i}>{f.label}</b>
              <div role="radiogroup" aria-labelledby={id+'-label-'+i} aria-required="true" className={q.choices}>
                {f.choices.map(choice=><label key={choice}>
                  <input type="radio" name={id+'-'+i} value={choice} checked={value===choice} disabled={busy||stale}
                    onChange={()=>edit(i,choice)}/>{choice}
                </label>)}
                {value&&<button type="button" className={s.link} disabled={busy||stale} onClick={()=>edit(i,'')}>Clear</button>}
              </div>
            </>:<label>
              {f.label}
              {f.kind==='select-one'?<select {...common}><option value="">Choose an answer</option>
                {f.choices.map(option=><option key={option} value={option}>{option}</option>)}
              </select>:f.kind==='textarea'?<textarea {...common} rows={4} maxLength={limit}/>:
                <input {...common} type={f.kind} maxLength={limit} step={f.kind==='number'?'any':undefined}/>}
            </label>}
            {f.kind==='textarea'&&<small>{value.length} / {limit} characters</small>}
          </div>
        </div>
      })}
      {issue&&!stale&&<p className={q.warning} role="alert">{issue}</p>}
      <div className={q.actions}>
        <span role="status">{stale?'Recheck to continue.':message}</span>
        <button type="button" disabled={!canSave} className={dirty?s.primary:s.btn} onClick={()=>request('save')}>Save answers</button>
        <button type="button" disabled={!canConfirm} className={dirty?s.btn:s.primary} onClick={()=>request('confirm')}>Confirm answers</button>
      </div>
      {confirmed&&<PrivatePacket job={job} email={email} report={report} answers={values}
        busy={busy} approved={!!data.reviewedAt} onApprove={files=>request('approve',files)}/>}
    </>}
  </section>
}
