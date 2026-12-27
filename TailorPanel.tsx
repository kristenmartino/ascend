import WritingReview from './quality/WritingReview'
import {originalDraft,browserGenerator} from './quality/original.mjs'
import {writingRules} from './quality/application-story.mjs'
import {researchFor} from './quality/automatic-research.mjs'
import LetterLibrary from './quality/LetterLibrary'
import {planStrategy} from './quality/strategy.mjs'
import {FoundationReview} from './FoundationControls'
import CareerLibrary from './CareerLibrary'
import {ProfileLink,ProfileContext} from './CareerProfile'
import {previewPlan} from './quality/selection.mjs'
import {useContext,useEffect,useMemo,useRef,useState} from 'react'
import {chooseLearning,compose,languageOptions,subset} from './tailor.mjs'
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
    {trace.foundation&&<small>Foundation · {trace.foundation.mode==='start'?'Starting résumé':'Reference'} · {trace.foundation.matched} matched · {trace.foundation.added} added · {trace.foundation.omitted} omitted · {trace.foundation.other} supporting references</small>}
    <small>Bullet versions · {trace.sources.map(r=>r.variant).join(' · ')}</small>
    {trace.skills?.length>0&&<small>Skill records · {trace.skills.join(' · ')}</small>}
  </details>
}

export default function Tailor({job,profile,readPosting,useDraft,applicationEmail,sample=false,localGenerate}:any){
  const [session,bind]=useState(()=>nextSession(null,profile,applicationEmail))
  const next=nextSession(session,profile,applicationEmail)
  if(next!==session)bind(next)
  const [selection,selectFoundation]=useState<any>(null)
  const choice=selection&&selection.job===job.id&&selection.profile===profile?selection.choice:undefined
  const forDraft=useMemo(()=>profile?{...profile,foundationChoice:choice}:profile,[profile,choice])
  const prepared=useMemo(()=>forApplication(forDraft,applicationEmail),[forDraft,applicationEmail])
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
  const [mode,selectMode]=useState(localGenerate?'browser':'match')
  const account=useContext(ProfileContext)
  const working=!!progress||!!account?.saving
  useEffect(()=>{
    let live=true
    const model=(window as any).LanguageModel
    Promise.resolve().then(()=>model?.availability(languageOptions)).then(x=>{
      if(!live)return
      report(x||'unavailable')
      if(x==='available'||localGenerate)selectMode('browser')
    }).catch(()=>{if(live)report('unavailable')})
    return ()=>{live=false;stop.current?.abort()}
  },[])
  useEffect(()=>{clear();update('');return ()=>{stop.current?.abort();stop.current=null}},[job.id,job.url,job.company,job.title,job.description,profile])
  useEffect(()=>{if(result)preview.current?.scrollIntoView({block:'start'})},[result])
  function clear(){show(null);fail('');tell('')}
  const {plan,message}=useMemo<any>(()=>{
    if(!profile)return {}
    try{return {plan:previewPlan(forDraft,job,family,focus)}}catch(e){return {message:e.message}}
  },[forDraft,job,family,focus])
  const priorities=useMemo(()=>profile&&plan&&descriptionKind(job)==='full'?
    planStrategy({profile,job}).priorities:[],[profile,plan,job])
  const ids=plan?[...plan.selected.filter(i=>!omit.includes(i.id)).map(i=>i.id),...extra]:[]
  const learning=chooseLearning(plan,courseChoices)
  const toggleCourse=x=><input type="checkbox" checked={x.selected} disabled={working} onChange={e=>{
    clear();setCourseChoices({...courseChoices,[x.id]:e.target.checked})
  }}/>
  const count=ids.length
  const supported=!!localGenerate||['available','downloadable','downloading'].includes(status)
  const byId=id=>profile.jobs.find(j=>j.id===id)?.name
  async function generate(){
    if(stop.current||!plan)return
    const controller=new AbortController()
    stop.current=controller
    const signal=controller.signal
    clear();update('Matching career evidence…')
    try{
      const picked=subset({...plan,learning},ids)
      update('Checking the job and company…')
      const research=await researchFor(job,sample?null:readPosting,signal)
      signal.throwIfAborted()
      const generate=mode==='browser'?(localGenerate||browserGenerator((window as any).LanguageModel)):undefined
      const draft=await originalDraft(prepared,job,picked,research,{generate,signal,focus,status:t=>!signal.aborted&&update(t)})
      if(!signal.aborted){
        chooseL(!!draft.coverLetter)
        tell(draft.notice||'')
        show({...draft,research})
      }
    }catch(e){if(!signal.aborted)fail(e.message)}
    finally{if(stop.current===controller){stop.current=null;update('')}}
  }
  const current=!!(job.resume||job.coverLetter)
  return <section className={s.tailor} aria-label="Application tailoring">
    <div className={s.tailorHead}>
      <div className={s.eyebrow}>Application studio</div>
      <h3>Tailor to this role</h3>
      {profile?<span>{profile.items.length} approved examples · {profile.roles.length} role families · {profile.date}</span>:
        <><p>Save your career profile once to draft materials across Ascend.</p><ProfileLink disabled={working}/></>}
    </div>
    {profile&&!sample&&<CareerLibrary {...{profile,job,plan}} disabled={working} setProfile={p=>{clear();exclude([]);add([]);setCourseChoices({});return account.save(p)}}/>}
    {profile&&!sample&&<LetterLibrary {...{job,profile}} family={plan?.family.id||''} disabled={working}
      save={p=>{clear();return account.save(p)}}/>}
    {account?.saving&&<p role="status">Saving career profile…</p>}
    {account?.error&&profile&&<p role="alert">{account.error} <ProfileLink/></p>}
    {issue&&<p className={s.caution} role="alert">{issue}</p>}
    {message&&<p className={s.caution}>{message}</p>}
    {plan&&<>
      <div className={s.pair}>
        <label>Role family<select disabled={working} value={family} onChange={e=>{clear();pick(e.target.value);exclude([]);add([]);setCourseChoices({})}}>
          <option value="">Auto{!family?' · '+plan.family.name:''}</option>
          {profile.roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
        </select></label>
        <label>Writing method<select disabled={working} value={mode} onChange={e=>{clear();selectMode(e.target.value)}}>
          <option value="match">Evidence match · résumé only</option>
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
      <QualityPanel key={JSON.stringify([next.serial,job.id,job.url,job.company,job.title,job.description,job.descriptionKind,profile.version,ids,family,focus,courseChoices,choice])}
        {...{profile:prepared,readPosting,job,ids,family,focus,sample,status,courseChoices,localGenerate}}/>
      {!sample&&<p>Generating a letter checks public job and company sources automatically. Ascend may use the company name to look up its website on Wikidata. Use Plan the full application for custom instructions or a different source.</p>}
      <p>{mode==='match'?'Prepare a résumé and check the company source. For a letter use on-device writing or request a full AI review.':status==='available'||localGenerate?'Writes an original letter and matching résumé summary from the selected work. A fresh on-device session checks the claims. Review the text before use.':'This will download the browser model, which can take several GB. Choose Evidence match to skip the download.'}</p>
      <div className={s.generate}>
        <button className={s.primary} disabled={working||count<2} onClick={generate}>{working?'Generating…':descriptionKind(job)==='summary'?'Generate from summary':result?'Generate again':'Generate application'}</button>
        {working&&<button className={s.btn} onClick={()=>{stop.current?.abort();stop.current=null;update('')}}>Stop</button>}
        {count<2&&<small>Select at least two examples.</small>}
      </div>
      {progress&&<p role="status">{progress}</p>}
      {result&&<div className={s.proposal} ref={preview}>
        <div className={s.eyebrow}>Preview · {result.trace.method}</div>
        <h3>Review your proposed draft</h3>
        <FoundationReview {...{profile,plan,result}} choice={choice||{}} disabled={working} onChange={nextChoice=>{
          try{
            const fresh=previewPlan({...profile,foundationChoice:nextChoice},job,family,focus)
            const selected=[...fresh.selected.filter(i=>!omit.includes(i.id)).map(i=>i.id),...extra]
            const picked=subset({...fresh,learning:chooseLearning(fresh,courseChoices)},selected)
            const draft={...compose(prepared,job,picked,null,'Evidence match',result.research),research:result.research}
            selectFoundation({job:job.id,profile,choice:nextChoice})
            chooseL(false);show(draft);fail('');tell('Résumé rebuilt. Generate again to write a letter for the new selection.')
          }catch(e){fail(e.message)}
        }}/>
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
        <details><summary>How Ascend writes the two drafts</summary><ol>{writingRules.map(rule=><li key={rule}>{rule}</li>)}</ol></details>
        <WritingReview summaryIssue={result.summaryIssue} letterIssue={result.letterIssue}/>
        {result.research?.reference&&<details className={s.trace}><summary>Company source for this letter</summary>
          <p>{result.research.reference.note}</p>
          <a href={result.research.reference.url} target="_blank" rel="noreferrer">Read the source</a>
        </details>}
        {result.trace.checks.map((x,i)=><p key={i} className={s.caution}>{x}</p>)}
        <p>Check facts and the contact line. {current?'Selected sections will replace the text in the editor. Saved versions stay available.':'Your answers stay unchanged.'} Nothing is saved or approved here.</p>
        {([['resume','Résumé',useResume,chooseR],['coverLetter','Cover letter',useLetter,chooseL]] as const).map(([k,label,checked,toggle])=><div key={k}>
          <label className={s.pick}><input type="checkbox" checked={checked} onChange={e=>toggle(e.target.checked)}/> Use {label.toLowerCase()}</label>
          {job[k]&&<details><summary>Compare current {label.toLowerCase()}</summary><p className={s.pre}>{job[k]}</p></details>}
          <div className={s.draftText} tabIndex={0} aria-label={label+' preview'}>{result[k]}</div>
        </div>)}
        <Trace trace={result.trace}/>
        {!sample&&<button className={s.primary} disabled={!useResume&&!(useLetter&&result.coverLetter)} onClick={()=>useDraft({
          ...(useResume?{resume:result.resume}:{}),...(useLetter&&result.coverLetter?{coverLetter:result.coverLetter}:{}),
          tailoring:{...result.trace,sections:[useResume?'Résumé':'',useLetter?'Cover letter':''].filter(Boolean)}
        })}>Use selected draft</button>}
      </div>}
    </>}
  </section>
}
