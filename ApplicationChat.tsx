import CareerEvidence from './CareerEvidence'
import {careerBrief} from './career-brief.mjs'
import {useHosted} from './routing/ModelContext'
import {inventory,insertProjects} from './career-context.mjs'
import {useModels} from './routing/ModelContext'
import {chatTask,selectModel} from './routing/models.mjs'
import {claimIssue} from './claim-review.mjs'
import {sections} from './resume-sections.mjs'
import {useEffect,useMemo,useRef,useState} from 'react'
import {chat,asksPay,intent,documents,matchingProfile,safeQuestions,screeningContext,stageChanges} from './application-chat.mjs'
import {languageOptions,checkProfile} from './tailor.mjs'
import c from './ReviewTools.module.css'
import s from './Workspace.module.css'

const starters=[
  ['Add AI projects','Add all relevant AI projects to my résumé.'],
  ['Review whole application','Assess my entire application against this posting. Cover the résumé, cover letter and available answers separately. Identify the strongest evidence, gaps and inconsistencies. Discuss first.'],
  ['Evaluate project selection','Compare the selected projects with alternatives in my profile. Rank them for this role and explain what to keep, replace or remove. Discuss first.'],
  ['Find gaps','As the hiring manager, what would keep you from interviewing me? Check the documents and answers for gaps or inconsistencies.'],
  ['Revise both documents','Propose specific improvements to both my résumé and cover letter based on this conversation and the job requirements. Explain each change.']
]
export default function ApplicationChat({job,profile,setProfile,readPosting,check,threads,setThreads,disabled,onUse,stage}:any){
  const models=useModels()
  const [open,toggle]=useState(false)
  const [input,write]=useState('')
  const nextRoute=selectModel(models,chatTask(intent(input),input)).route
  const [status,statusTo]=useState('')
  const [error,setError]=useState({message:'',staging:false})
  function report(message:string,staging=false){
    setError({message,staging})
  }
  const pending=useRef<AbortController|null>(null)
  const key=JSON.stringify([job.id,job.url,job.company,job.title])
  const turns=threads[key]||[]
  const last=turns.at(-1)
  const selected=last?.changes.filter(x=>x.decision==='accepted')||[]
  const connected=matchingProfile(job,profile)
  const {automatic}=useHosted()
  const career=useMemo(()=>open&&connected&&!['projects','rank'].includes(intent(input))&&!asksPay(input,turns)?
    careerBrief(profile,job,input):null,[open,connected,profile,job,input,turns])
  const reviewOnly=useMemo(()=>open&&connected?inventory(profile,job,input).filter(x=>x.kind==='review'&&
    (x.named||(/\bprojects?\b/i.test(input)&&x.score>0))):[],[open,connected,profile,job,input])
  const contextRows:Array<{id:string,field:string,editable:boolean,section?:string}>=open?documents(job):[]
  const areas=Array.from(new Set<string>(contextRows.filter(r=>r.section&&sections[r.section]).map(r=>sections[r.section].label)))
  const warnings=last?.changes.map(x=>claimIssue(contextRows.find(r=>r.id===x.id),x.after,job,profile))||[]
  const blocked=last?.changes.some((x,i)=>x.decision==='accepted'&&warnings[i])
  const live=check?.questions?JSON.stringify(screeningContext(check)):null
  const questions=live?JSON.parse(live):safeQuestions(threads['questions'+key])
  useEffect(()=>{
    if(live)setThreads(prev=>({...prev,['questions'+key]:JSON.parse(live)}))
  },[live,key,setThreads])
  // The workspace retains turns across remounts. Store only a digest in each
  // turn, and block staging while checking a new context (including a remount).
  const context=useMemo(()=>({key,resume:job.resume,letter:job.coverLetter,answers:job.answers,
    description:job.description,kind:job.descriptionKind,versions:job.versions,questions,profile:connected?profile:null}),
    [key,job.resume,job.coverLetter,job.answers,job.description,job.descriptionKind,job.versions,JSON.stringify(questions),connected,profile])
  const [verified,verify]=useState<{context:typeof context,digest:string}|null>(null)
  useEffect(()=>{
    if(!open)return
    let active=true
    async function fingerprint(){
      const bytes=new TextEncoder().encode(JSON.stringify(context))
      const hash=await crypto.subtle.digest('SHA-256',bytes)
      if(active)verify({context,digest:btoa(String.fromCharCode(...new Uint8Array(hash)))})
    }
    fingerprint().catch(()=>{if(active)verify({context,digest:''})})
    return ()=>{active=false}
  },[open,context])
  const snapshot=verified?.context===context?verified.digest:null
  const stale=!snapshot||last?.snapshot!==snapshot
  // Keep the public posting resolved for this turn. The snapshot still
  // invalidates the whole selection after a local edit or profile change.
  const projectJob=last?.projectRequest&&!stale?{...job,description:last.projectDescription}:null
  const projects=connected&&projectJob?inventory(profile,projectJob,last.request).filter(x=>last.options.includes(x.id)):[]
  function addProjects(){
    if(!projectJob||!connected||disabled||pending.current)return
    try{onUse(insertProjects(profile,projectJob,last.selected,last.request))}
    catch(e){report(e.message,true)}
  }
  const working=!!status
  const prompt=useRef<HTMLTextAreaElement>(null)
  useEffect(()=>()=>pending.current?.abort(),[])
  function save(items){
    setThreads(prev=>({...prev,[key]:items}))
  }
  function update(i,patch){
    if(error.staging)report('')
    save([...turns.slice(0,-1),{...last,changes:last.changes.map((x,j)=>j===i?{...x,...patch}:x)}])
  }
  async function ask(){
    const request=input.trim()
    if(disabled||pending.current||!request||!snapshot)return
    const ctrl=new AbortController()
    pending.current=ctrl
    statusTo('Checking model availability…');report('')
    try{
      const model=models
      const {route,client}=selectModel(model,chatTask(intent(request),request))
      if(!asksPay(request,turns)&&!['rank','projects'].includes(intent(request))){
        const available=await client?.availability(languageOptions)
        if(!available||available==='unavailable')throw Error('Use Chrome with on-device AI enabled. Your drafts are unchanged.')
      }
      ctrl.signal.throwIfAborted()
      const reply=await chat({job,profile,questions,turns,request,model,readPosting,signal:ctrl.signal,progress:statusTo})
      ctrl.signal.throwIfAborted()
      const method=reply.projectRequest?'Local project selection':reply.payLookup||reply.feedback?.startsWith('Posting excerpt')?'Posting lookup':route.label+' · '+route.persona
      save([...turns,{...reply,method,snapshot}]);write('')
    }catch(e){
      if(!ctrl.signal.aborted)report(/^(Use Chrome|A section|This application)/.test(e.message)?e.message:'Could not complete this review. Check the selected model and review the request.')
    }finally{pending.current=null;statusTo('')}
  }
  function use(){
    try{
      const patch=stageChanges(job,documents(job),selected,profile)
      if(!stale&&selected.length)onUse(patch)
    }catch(e){report(e.message,true)}
  }
  return <div className={c.tool}>
    <button type="button" className={c.ask} aria-expanded={open} onClick={()=>toggle(!open)}>Chat about this application</button>
    {open&&<section className={c.panel} aria-label="Application chat">
      <div className={c.bar}><b>{job.company} · {job.title}</b>
        {!!turns.length&&<button type="button" disabled={working} className={s.link} onClick={()=>{save([]);report('');write('')}}>Clear chat</button>}</div>
      <small>{last?.method&&<>Last response · {last.method}. </>}Chat stays in this workspace until refresh or sign-out. Personal decisions are withheld. Nothing is sent to the employer.</small>
      <details><summary>Whole application · {areas.length} résumé sections · {contextRows.some(r=>r.field==='coverLetter'&&r.editable)?'Cover letter included':'No cover letter body available'}</summary>
        <p>{areas.join(' · ')||'No recognized résumé sections'}</p>
        <p>Ask about the entire application here. Proposed edits are shown one passage at a time so you can choose which to keep. Contact details are excluded.</p>
      </details>
      <small>{live||questions.length?questions.length+' screening questions'+(!live?' from last review':''):'Questions not loaded · Check questions in Review'} · {connected?profile.items.length+' profile examples':'Saved materials only'}</small>
      {connected&&<small>Career library · {profile.library?.projects.length||0} catalog records · {profile.library?.stars.length||0} starred references. {automatic?'Asking hosted AI sends matched career evidence automatically.':'Review matched evidence below.'} Project additions run locally.</small>}
      <CareerEvidence career={career} hosted={nextRoute.provider!=='browser'}/>
      {reviewOnly.length>0&&<details><summary>Catalog matches needing review ({reviewOnly.length})</summary>
        <p>These stay on this device. Confirm your contribution and add approved wording to the profile before reuse.</p>
        {reviewOnly.map(x=><p key={x.id}><b>{x.label}</b> · {x.limits.join(' · ')}<br/>{x.text}</p>)}
      </details>}
      {!connected&&<label>{profile?'Profile name differs from résumé. Choose a matching profile.':'Connect Ascend-Profile.json to compare other projects'}
        <input type="file" accept=".json" disabled={working||disabled} onChange={async e=>{
          const file=e.target.files?.[0];e.target.value=''
          if(!file)return
          try{
            if(file.size>1000000)throw Error()
            const p=checkProfile(JSON.parse(await file.text()))
            if(!matchingProfile(job,p))throw Error()
            setProfile(p);report('')
          }catch{report('Select a valid career profile matching the résumé name.')}
        }}/></label>}
      {turns.slice(0,-1).map((t,i)=><details key={i}><summary>{t.request}</summary><div className={c.history}>{t.feedback}
        {t.changes.map(x=><p key={x.id}>{x.decision} · {x.after}</p>)}</div></details>)}
      {last&&<div className={c.reply} aria-live="polite"><b>{last.request}</b>{last.feedback}
        <p><small>{last.partial?'Full posting unavailable. Check the original listing.':last.reduced?'Full posting available · AI retry used excerpts':'Full posting'}{last.sectioned?' · Reviewed in sections using summarized evidence.':''}</small></p>
        {last.issues?.map(issue=><p key={issue}>{issue}</p>)}
        {!!last.skipped&&<p>{last.skipped} unsupported edits omitted. Ask for another revision.</p>}</div>}
      {snapshot===''&&<p role="alert">Unable to verify the draft. Reopen the workspace in a secure browser.</p>}
      {last?.projectRequest&&stale&&<small>The résumé or profile changed. Ask again to refresh suggestions.</small>}
      {projects.length>0&&<div className={c.history}>
        {projects.map(x=><div key={x.kind+x.id}>
          {x.kind==='review'?<p><b>{x.label}</b> · Needs approved wording · {x.limits.join(' · ')}</p>:
          <label><input type="checkbox" checked={last.selected.includes(x.id)} disabled={working||disabled}
            onChange={e=>save([...turns.slice(0,-1),{...last,selected:e.target.checked?[...last.selected,x.id]:last.selected.filter(id=>id!==x.id)}])}/>
            <b>{x.label} · {x.kind}</b> {x.text}</label>}
          <small>{x.matches.length?'Posting overlap · '+x.matches.slice(0,6).join(', '):'Check relevance to this role.'}</small>
          {x.kind!=='review'&&<small>{x.limits.join(' · ')}</small>}
        </div>)}
        <button type="button" className={s.primary} disabled={working||disabled||!last.selected.length} onClick={addProjects}>
          {stage?'Review projects in Materials':'Insert selected projects'} ({last.selected.length})</button>
        <small>Review the new sections and save the draft in Materials. Approval is separate.</small>
      </div>}
      {last?.changes.length>0&&snapshot===null&&<small>Checking application context…</small>}
      {last?.changes.length>0&&!!snapshot&&(stale?<p>Application context changed. Ask again to revise the current draft.</p>:<>
        <b>Suggested changes ({last.changes.length})</b>
        <small>Each card shows one proposed change from the application review.</small>
        {last.changes.map((x,i)=><div className={c.history} key={x.id}>
          <div className={c.bar}><b>{x.section?sections[x.section].label:'Cover letter'} · Change {i+1} of {last.changes.length}</b><small>{x.decision}</small></div>
          <p>{x.why}</p><small>Before</small><div className={c.excerpt}>{x.before}</div>
          <label>After<textarea rows={3} value={x.after} maxLength={3500} disabled={working||disabled}
            onChange={e=>update(i,{after:e.target.value,decision:'pending'})}/></label>
          {warnings[i]&&<p role="alert">{warnings[i]}</p>}
          <div className={c.prompts}>{['Accept','Reject'].map(a=><button type="button" key={a} disabled={working||disabled||(a==='Accept'&&!!warnings[i])}
            aria-pressed={x.decision===a.toLowerCase()+'ed'} onClick={()=>update(i,{decision:a.toLowerCase()+'ed'})}>{a}</button>)}</div>
        </div>)}
        <button type="button" className={s.primary} disabled={working||disabled||blocked||!selected.length} onClick={use}>
          {stage?'Review selected edits in Materials':'Insert selected edits'} ({selected.length})</button>
        <small>Only accepted edits go into the editor. Check facts and save there. A follow-up replaces the active suggestions.</small>
      </>)}
      <div className={c.prompts}>{starters.map(([label,text])=><button type="button" key={label} disabled={working||disabled}
        onClick={()=>{write(text);prompt.current?.focus()}}>{label}</button>)}</div>
      <small>{asksPay(input,turns)?'Posting pay lookup · Discussion only':intent(input)==='projects'?'Select project additions · Review before saving':intent(input)==='edit'?'Edit suggestions · Review before saving':intent(input)==='rank'?'Project comparison · Discussion only':'Discussion only · Ask to rewrite or revise for suggested edits'}</small>
      {input.trim()&&intent(input)!=='projects'&&<small>{asksPay(input,turns)?'Posting lookup':nextRoute.label+' · '+nextRoute.persona}</small>}
      <div className={c.compose}>
        <textarea ref={prompt} aria-label="Application message" placeholder={last?'Ask a follow-up or refine the edits…':'Ask about the whole application…'}
          rows={3} maxLength={1800} value={input} disabled={working||disabled} onChange={e=>write(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();void ask()}}}/>
        {working?<button type="button" className={s.btn} onClick={()=>pending.current?.abort()}>Stop</button>:
          <button type="button" className={s.primary} disabled={disabled||!input.trim()||!snapshot} onClick={ask}>Ask about application</button>}
      </div>
      {working&&<small role="status">{status}</small>}
      {error.message&&<p role="alert">{error.message}</p>}
    </section>}
  </div>
}
