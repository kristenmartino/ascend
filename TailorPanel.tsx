import {planStrategy} from './quality/strategy.mjs'
import CareerLibrary from './CareerLibrary'
import {previewPlan} from './quality/selection.mjs'
import {useEffect,useMemo,useRef,useState} from 'react'
import {browserWrite,checkProfile,chooseLearning,compose,languageOptions,subset,writingInput} from './tailor.mjs'
import {forApplication,nextSession} from './quality/session.mjs'
import {descriptionKind} from './posting.mjs'
import QualityPanel from './quality/QualityPanel'
import s from './Workspace.module.css'

export function Trace({trace}:any){
  if(!trace)return null
  return <details className={s.trace}>
    <summary>{trace.method} · {trace.family} · {trace.sources.length} examples</summary>
    <p>Draft basis · Profile {trace.version}. {trace.sections?.join(' + ')}{trace.edited?' · Edited after generation':''}</p>
    {trace.descriptionKind&&<p>Job description · {trace.descriptionKind==='full'?'Full posting':trace.descriptionKind==='summary'?'Source summary':trace.descriptionKind==='short'?'Short description':'Provided text'}{trace.postingDate?' · '+new Date(trace.postingDate).toLocaleDateString():''}</p>}
    {trace.checks.map((v,i)=><p key={i} className={s.caution}>{v}</p>)}
    {(!trace.sections||trace.sections.includes('Résumé'))&&trace.summary.length>0&&<p>Summary · {trace.summary.join(', ')}</p>}
    {(!trace.sections||trace.sections.includes('Cover letter'))&&trace.letter.map((r,i)=>r.length>0&&<p key={i}>Letter ¶{i+1} · {r.join(', ')}</p>)}
    {(!trace.sections||trace.sections.includes('Résumé'))&&[...(trace.credentials||[]),...(trace.courseProjects||[]),...(trace.subjects||[])].length>0&&
      <small>Education records · {[...(trace.credentials||[]),...(trace.courseProjects||[]),...(trace.subjects||[])].join(' · ')}</small>}
    <small>Bullet versions · {trace.sources.map(r=>r.variant).join(' · ')}</small>
    {trace.skills?.length>0&&<small>Skill records · {trace.skills.join(' · ')}</small>}
  </details>
}

export default function Tailor({job,profile,setProfile,useDraft,applicationEmail,sample=false,localGenerate}:any){
  const [session,bind]=useState(()=>nextSession(null,profile,applicationEmail))
  const next=nextSession(session,profile,applicationEmail)
  if(next!==session)bind(next)
  const prepared=useMemo(()=>forApplication(profile,applicationEmail),[profile,applicationEmail])
  const [focus,guide]=useState('')
  const [family,pick]=useState('')
  const [omit,exclude]=useState<string[]>([])
  const [extra,add]=useState<string[]>([])
  const [courseChoices,setCourseChoices]=useState<Record<string,boolean>>({})
  const [result,show]=useState<any>(null)
  const [notice,tell]=useState('')
  const [issue,fail]=useState('')
  const [status,report]=useState('checking')
  const [progress,update]=useState('')
  const stop=useRef<AbortController|null>(null)
  const preview=useRef<HTMLDivElement>(null)
  const [useResume,chooseR]=useState(true)
  const [useLetter,chooseL]=useState(true)
  const [mode,selectMode]=useState('match')
  const working=!!progress
  useEffect(()=>{
    let live=true
    const model=(window as any).LanguageModel
    Promise.resolve().then(()=>model?.availability(languageOptions)).then(x=>{
      if(!live)return
      report(x||'unavailable')
      if(x==='available')selectMode('browser')
    }).catch(()=>{if(live)report('unavailable')})
    return ()=>{live=false;stop.current?.abort()}
  },[])
  useEffect(()=>{if(result)preview.current?.scrollIntoView({block:'start'})},[result])
  function clear(){show(null);fail('');tell('')}
  async function readProfile(file:File){
    if(!file)return
    clear()
    try{
      if(file.size>1_000_000)throw Error('Choose a career profile smaller than 1 MB.')
      const p=checkProfile(JSON.parse(await file.text()))
      setProfile(p);pick('');exclude([]);add([]);setCourseChoices({})
    }catch(e){fail(e instanceof SyntaxError?'Could not read this JSON file.':e.message)}
  }
  const {plan,message}=useMemo<any>(()=>{
    if(!profile)return {}
    try{return {plan:previewPlan(profile,job,family,focus)}}catch(e){return {message:e.message}}
  },[profile,job,family,focus])
  const priorities=useMemo(()=>profile&&plan&&descriptionKind(job)==='full'?
    planStrategy({profile,job}).priorities:[],[profile,plan,job])
  const ids=plan?[...plan.selected.filter(i=>!omit.includes(i.id)).map(i=>i.id),...extra]:[]
  const learning=chooseLearning(plan,courseChoices)
  const toggleCourse=x=><input type="checkbox" checked={x.selected} disabled={working} onChange={e=>{
    clear();setCourseChoices({...courseChoices,[x.id]:e.target.checked})
  }}/>
  const count=ids.length
  const supported=['available','downloadable','downloading'].includes(status)
  const byId=id=>profile.jobs.find(j=>j.id===id)?.name
  async function generate(){
    if(stop.current||!plan)return
    const controller=new AbortController()
    stop.current=controller
    const signal=controller.signal
    clear();update('Matching career evidence…')
    try{
      const picked=subset({...plan,learning},ids)
      let prose=null,method='Evidence match'
      if(mode==='browser'){
        try{
          update('Preparing on-device AI…')
          prose=await browserWrite((window as any).LanguageModel,writingInput(job,picked,focus),signal,t=>!signal.aborted&&update(t))
          method='On-device AI'
          report('available')
        }catch(e){
          if(signal.aborted)return
          tell('On-device AI could not return a verified structure. Showing an evidence match instead. Check the wording before using it.')
        }
      }
      if(!signal.aborted){
        show(compose(prepared,job,picked,prose,method))
      }
    }catch(e){if(!signal.aborted)fail(e.message)}
    finally{if(stop.current===controller){stop.current=null;update('')}}
  }
  const current=!!(job.resume||job.coverLetter)
  return <section className={s.tailor} aria-label="Application tailoring">
    <div className={s.tailorHead}>
      <div className={s.eyebrow}>Application studio</div>
      <h3>{profile?'Tailor to this role':'Connect your career profile'}</h3>
      {profile?<><span>{profile.items.length} approved examples · {profile.roles.length} role families · {profile.date}</span>
        {!sample&&<button className={s.link} disabled={working} onClick={()=>{clear();setProfile(null);exclude([]);add([]);setCourseChoices({});pick('')}}>Disconnect profile</button>}</>:
        <><p>Choose Ascend-Profile.json on this device. It stays in this tab until you disconnect, refresh or sign out. Saving shares the selected materials, evidence IDs and review notes with your workspace.</p>
        <label>Career profile<input type="file" accept=".json" onChange={e=>readProfile(e.target.files?.[0])}/></label></>}
    </div>
    {profile&&!sample&&<CareerLibrary {...{profile,job,plan}} disabled={working} setProfile={p=>{clear();setProfile(p);exclude([]);add([]);setCourseChoices({})}}/>}
    {issue&&<p className={s.caution} role="alert">{issue}</p>}
    {message&&<p className={s.caution}>{message}</p>}
    {plan&&<>
      <div className={s.pair}>
        <label>Role family<select disabled={working} value={family} onChange={e=>{clear();pick(e.target.value);exclude([]);add([]);setCourseChoices({})}}>
          <option value="">Auto{!family?' · '+plan.family.name:''}</option>
          {profile.roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
        </select></label>
        <label>Writing method<select disabled={working} value={mode} onChange={e=>{clear();selectMode(e.target.value)}}>
          <option value="match">Evidence match</option>
          <option value="browser" disabled={!supported}>On-device AI{!supported?' · '+status:''}</option>
        </select></label>
      </div>
      <label>What should stand out? <small>Optional</small>
        <input disabled={working} placeholder="e.g. SQL reconciliation and reporting for leadership" value={focus} maxLength={450} onChange={e=>{clear();guide(e.target.value)}}/>
      </label>
      <details>
        <summary>Choose examples · {count} selected</summary>
        <p>Adjust the list below. Changing role family or emphasis resets your selection.</p>
        {[...plan.selected,...plan.other.filter(i=>extra.includes(i.id))].map(i=><label key={i.id} className={s.example}>
          <input type="checkbox" disabled={working} checked={!omit.includes(i.id)} onChange={e=>{clear();if(extra.includes(i.id)){add(extra.filter(id=>id!==i.id));return}exclude(e.target.checked?omit.filter(x=>x!==i.id):[...omit,i.id])}}/>
          <span><b>{byId(i.job)}</b><small>{i.variant}</small>{i.text}
          {i.limits?.length>0&&<small>Scope · {i.limits.join(' · ')}</small>}</span>
        </label>)}
        {plan.other.length>0&&<label>Add another example<select value="" disabled={working} onChange={e=>{if(e.target.value){clear();add([...extra,e.target.value])}}}>
          <option value="">Browse remaining examples</option>
          {plan.other.filter(i=>!extra.includes(i.id)).map(i=><option key={i.id} value={i.id}>{byId(i.job)} · {i.text.slice(0,85)}…</option>)}
        </select></label>}
      </details>
      {learning&&<details>
        <summary>Credentials &amp; coursework · {learning.credentials.filter(x=>x.selected).length} credentials selected · {learning.projects.length} projects available</summary>
        <p>These choices affect the résumé only. Check the suggested credentials and select any course projects or topics you want to include.</p>
        <b>Credentials</b>
        {learning.credentials.map(c=><label key={c.id} className={s.example}>
          {toggleCourse(c)}<span>{c.label}</span>
        </label>)}
        <b>Course projects</b>
        <p>These are proposed descriptions of completed coursework. Selected projects appear separately from employment.</p>
        {learning.projects.map(x=><label key={x.id} className={s.example}>
          {toggleCourse(x)}<span><b>{x.name}</b>
            {x.hits.length>0&&<small>Matches · {x.hits.slice(0,3).join(' · ')}</small>}
            {x.text}<small>{x.scope}</small>
          </span>
        </label>)}
        <details>
          <summary>Course topics · {learning.subjects.filter(x=>x.selected).length} selected</summary>
          {learning.subjects.map(x=><label key={x.id} className={s.example}>
            {toggleCourse(x)}<span>{x.label}{x.hits.length>0&&<small>Matches · {x.hits.slice(0,3).join(' · ')}</small>}</span>
          </label>)}
        </details>
      </details>}
      <QualityPanel key={JSON.stringify([next.serial,job.id,job.company,job.title,job.description,job.descriptionKind,profile.version,ids,family,focus,courseChoices])}
        {...{profile:prepared,job,ids,family,focus,sample,status,courseChoices,localGenerate}}/>
      <p>{mode==='match'?'Matches this job to your approved examples on this device and assembles a draft without generative AI.':status==='available'?'On this device, AI prioritizes résumé examples and skills, selects two examples for your letter and writes a proposed first step for the role. Your past work stays in your own wording.':'This will download the browser’s AI model, which can take several GB. Choose Evidence match to skip the download.'}</p>
      <div className={s.generate}>
        <button className={s.primary} disabled={working||count<2} onClick={generate}>{working?'Generating…':descriptionKind(job)==='summary'?'Generate from summary':result?'Generate again':'Generate application'}</button>
        {working&&<button className={s.btn} onClick={()=>{stop.current?.abort();stop.current=null;update('')}}>Stop</button>}
        {count<2&&<small>Select at least two examples.</small>}
      </div>
      {progress&&<p role="status">{progress}</p>}
      {result&&<div className={s.proposal} ref={preview}>
        <div className={s.eyebrow}>Preview · {result.trace.method}</div>
        <h3>Review your proposed draft</h3>
        {priorities.length>0&&<details className={s.trace}><summary>Check job requirements against this résumé</summary>
          {priorities.map((priority,i)=>{
            const matches=priority.ids.filter(id=>result.trace.sources.some(x=>x.id===id))
            return <div key={i}><p>{priority.text}</p>
              {matches.length?matches.map(id=><p key={id}><b>{id}</b> · {profile.items.find(x=>x.id===id)?.text}</p>):
                <p className={s.caution}>{priority.ids.length?'Related example outside this draft. Check Choose examples.':'No clear supporting example. Check this requirement.'}</p>}</div>
          })}
          <small>Matches are suggestions. Check responsibility, scope and results against each source.</small>
        </details>}
        {notice&&<p className={s.caution} role="status">{notice}</p>}
        {result.trace.checks.map((x,i)=><p key={i} className={s.caution}>{x}</p>)}
        <p>Check facts and the contact line. {current?'Selected sections will replace the text in the editor. Saved versions stay available.':'Your answers stay unchanged.'} Nothing is saved or approved here.</p>
        {([['resume','Résumé',useResume,chooseR],['coverLetter','Cover letter',useLetter,chooseL]] as const).map(([k,label,checked,toggle])=><div key={k}>
          <label className={s.pick}><input type="checkbox" checked={checked} onChange={e=>toggle(e.target.checked)}/> Use {label.toLowerCase()}</label>
          {job[k]&&<details><summary>Compare current {label.toLowerCase()}</summary><p className={s.pre}>{job[k]}</p></details>}
          <div className={s.draftText} tabIndex={0} aria-label={label+' preview'}>{result[k]}</div>
        </div>)}
        <Trace trace={result.trace}/>
        {!sample&&<button className={s.primary} disabled={!useResume&&!useLetter} onClick={()=>useDraft({
          ...(useResume?{resume:result.resume}:{}),...(useLetter?{coverLetter:result.coverLetter}:{}),
          tailoring:{...result.trace,sections:[useResume?'Résumé':'',useLetter?'Cover letter':''].filter(Boolean)}
        })}>Use selected draft</button>}
      </div>}
    </>}
  </section>
}
