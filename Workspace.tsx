import DraftLibrary from './browser-agent/DraftLibrary'
import StrategyPreview from './quality/StrategyPreview'
import {FoundationImport} from './FoundationControls'
import {ProfileContext,ProfileDialog,ProfileLink,useCareerProfile} from './CareerProfile'
import {useHosted} from './routing/ModelContext'
import {withHistory} from './career-context.mjs'
import {useEvidence,EarlierAttempt,PersonalPreferences} from './PersonalReview'
import OneTimeReview from './OneTimeReview'
import {previousAttempt} from './reconcile.mjs'
import {hasAttempt} from './attempt-hold.mjs'
import {bindReview} from './approved-answers.mjs'
import {steps,ReviewSteps,useDraftFlow,DraftQuestions,DraftPreview} from './DraftFlow'
import {currentProof} from './screening.mjs'
import {answerText,materialsFallback,renewedApproval,requireDraftReview} from './draft-review.mjs'
import {mayApprove,requiresApplicant} from './helper-access.mjs'

import {submissionsPaused} from './submission-pause.mjs'
import ApplicationChat from './ApplicationChat'
import {SortHeading,SortMenu} from './SortControls'
import {opportunities,orderRows} from './table-order.mjs'
import CareerHub,{useCareer,Coach} from './CareerHub'
import ReviewAI from './ReviewAI'
import DailyQueue,{SingleDelivery} from './DailyQueue'
import JobLinks,{LinkPreferences,FitExplanation} from './JobLinks'
import {defaultCriteria} from './link-fit.mjs'
import {updateCriteria,withFit} from './job-links.mjs'
import Planner from './Planner'
import {TodayGuide} from './PlanGuide'
import { useId, useEffect, useMemo, useRef, useState } from 'react'
import {
  stages, today, weekCount, scoreJob, blankJob, previewImport, importSelected,
  saveJob, isSubmitted, safeUrl, matchJob
} from './workflow.mjs'
import s from './Workspace.module.css'
import {descriptionKind,publicPosting,capturePosting,pastePosting} from './posting.mjs'
import ApplyPanel from './ApplyPanel'
import {destination,lockedRun,validEmail} from './delivery.mjs'
import Tailor,{Trace} from './TailorPanel'

const paths = {
  plus: 'M12 5v14M5 12h14',
  upload: 'M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5',
  edit: 'M4 16 16 4a2.83 2.83 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  right: 'M9 6l6 6-6 6', left: 'M15 6l-6 6 6 6',
  out: 'M14 4h6v6M20 4 9 15M10 5H4v15h15v-6',
  search: 'M17 10a7 7 0 1 0-14 0 7 7 0 0 0 14 0zm-2 5 6 6',
  close: 'M6 6l12 12M6 18 18 6',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3',
  refresh: 'M20 4v5h-5m5 0a8.5 8.5 0 1 0 0 7',
  person: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 5 0 0 1 16 0v2',
  sliders: 'M3 8h4m4 0h10M3 16h10m4 0h4M11 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0zm6 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0z',
  check: 'M5 12l5 5L20 6',
  bell: 'M6 10a6 6 0 0 1 12 0v3l2 4H4l2-4zM10 20q2 3 4 0M12 3V2',
  draft: 'M14 3H5v18h14V8zM14 3v6h5M9 13h6M9 17h4',
  ready: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0zM8 12l3 3 5-6',
  inbox: 'M3 14l4-9h10l4 9v5H3zM3 14h6l1 2h4l1-2h6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
}
function Icon({ name, size = 17 }: {name: keyof typeof paths, size?: number}) {
  return <svg width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]}/></svg>
}
const trackName = { A: 'Immediate income', B: 'Long-term career' }
const fields = { skills: 'Skills', experience: 'Experience', interest: 'Interest', compensation: 'Compensation', location: 'Location' }
const materials = { resume: 'Résumé', coverLetter: 'Cover letter', answers: 'Application answers' }
const hasText = (job: any) => Object.keys(materials).some(k => job[k]?.trim())
const inReview = j => j.status === 'Preparing' || (j.status === 'Saved' && hasText(j))
const due = (j, day) => j.status !== 'Closed' && j.followUp && j.followUp <= day
const dayText = (date, long = false) => {
  if (!date || isNaN(Date.parse(date))) return '—'
  return new Date(date.slice(0,10) + 'T12:00:00Z').toLocaleDateString('en-US', long
    ? {weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC'}
    : {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'})
}
const stamp = value => new Date(value).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/New_York',timeZoneName:'short'})
const number = n => n.toLocaleString('en-US')
const pageSize = 20
const filters = {q:'', stage:'', source:'', track:'', sort:'Priority'}
const tabNames = ['Today','Pipeline','Review']

export default function Workspace({draftAccess,practice,supervisedStatus,manualReview,oneReview,reviewRole,personal,recoverAttempt,data,profileAccess,careerAccess,actor,preview,busy,error,save,refresh,lock,readPosting,applyNow,planAccess,studyLinks,planHistory,owner,applySelected,checkForm,privatePanel}:any) {
  const tabs = careerAccess ? ['Today',...(planAccess?['Planner','Activity']:[]),'Applications','Network','Insights','Review'] : planAccess ? ['Today','Planner','Activity','Pipeline','Review'] : tabNames
  const [preparing,prepare]=useState(false)
  const lockedUI=busy||preparing
  const [threads,setThreads]=useState<any>({})
  const account=useCareerProfile(profileAccess)
  const profile=useMemo(()=>withHistory(account.profile,data.jobs),[account.profile,data.jobs])
  const [page, pageTo] = useState(0)
  const [view, setView] = useState(()=>{
    const hash=typeof window!=='undefined'?window.location.hash:''
    if(careerAccess){
      const tab=tabs.find(t=>'#'+t.toLowerCase()===hash)
      if(tab)return tab
      if(hash==='#archive')return 'Archive'
      if(hash==='#outreach'||hash==='#messages')return 'Network'
    }
    if(!planAccess)return 'Today'
    return hash==='#activity'?'Activity':hash==='#planner'?'Planner':'Today'
  })
  const [plannerDirty, setPlannerDirty] = useState(false)
  const leavePlanner = () => !plannerDirty || window.confirm('Discard unsaved planner edits?')
  useEffect(()=>{
    if(!plannerDirty)return
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[plannerDirty])
  const [filter, update] = useState(filters)
  const [queueLinks,focusLinks]=useState<string[]>([])
  const [modal, setModal] = useState('')
  const [privateRole,setPrivateRole]=useState<any>(null)
  const [role, setRole] = useState<any>(null)
  const [revision,stageRevision]=useState<any>(null)
  const [message, notify] = useState('')
  const [day, setDay] = useState(()=>today())
  const {jobs, goal, weights} = data
  const hub=useCareer(careerAccess,owner,data,day,planAccess)
  const [focus,focusOn]=useState<any>(null)
  const toHub=(next,entry=null)=>{if(go(next))focusOn(entry)}
  const change = (patch) => { update(f=>({...f,...patch})); pageTo(0) }
  const leaveReview=()=>view!=='Review'||!privatePanel||
    window.dispatchEvent(new Event('ascend-leave-review',{cancelable:true}))
  function go(next, patch={}) {
    if(next!==view&&!leaveReview())return false
    if(lockedUI||hub.saving)return false
    if(['Planner','Activity'].includes(view)&&next!==view&&!leavePlanner())return
    if(careerAccess||['Planner','Activity'].includes(next)||['#activity','#planner'].includes(window.location.hash))
      window.history.replaceState(null,'',window.location.pathname+window.location.search+(next==='Today'?'':'#'+next.toLowerCase()))
    focusLinks([])
    setView(next)
    focusOn(null)
    update({...filters, sort: next === 'Pipeline' ? 'Latest' : 'Priority', ...patch})
    pageTo(0)
    return true
  }
  function open(job: any = null, change:any=null) { if(lockedUI)return; stageRevision(change); setRole(job); setModal('role') }
  function done(text, target?) { setModal(''); notify(text); if(target) go(target) }
  useEffect(()=>{
    const id = setInterval(()=>setDay(today()),30000)
    return ()=>clearInterval(id)
  },[])
  useEffect(()=>{
    if(!message) return
    const id = setTimeout(()=>notify(''),4500)
    return ()=>clearTimeout(id)
  },[message])
  const counts = useMemo(()=>({
    submitted:weekCount(jobs,day),
    review:jobs.filter(inReview).length,
    ready:jobs.filter(j=>j.status==='Approved').length,
    due:jobs.filter(j=>due(j,day)).length
  }),[jobs,day])
  const sources = useMemo(()=> Array.from(new Set<string>([...jobs.map(j=>j.source),
    view==='Review'?privateRole?.source:null].filter(Boolean))).sort(),[jobs,view,privateRole])
  const defaultOrder=view==='Pipeline'?'Latest':'Priority'
  const sortRoles=sort=>change({sort})
  const list = useMemo(()=>{
    const needle = filter.q.trim().toLowerCase()
    // Only a display row joins the list. The private packet never enters
    // shared workspace data, planner, scoring, answer memory or delivery.
    const display=view==='Review'&&privateRole&&privatePanel?[...jobs,privateRole]:jobs
    const rows = display.filter(j=>{
      if(view==='Today' && !['Saved','Preparing','Approved'].includes(j.status) && !due(j,day)) return false
      if(view==='Review' && j!==privateRole && !inReview(j)) return false
      if(filter.stage==='Due' ? !due(j,day) : filter.stage && j.status!==filter.stage) return false
      if(filter.source && j.source!==filter.source || filter.track && j.track!==filter.track) return false
      return !needle || [j.company,j.title,j.reqId,j.location].join(' ').toLowerCase().includes(needle)
    }).map(j=>{
      if(j===privateRole)return {j,cue:'Review materials',kind:'Private',score:null}
      const isDue=due(j,day)
      const cue=isDue?'Follow up':j.status==='Approved'?(lockedRun(j)?'Check submission':j.dispatch?.state==='manual'?(['questions','changed'].includes(j.dispatch.reason)&&['greenhouse','lever'].includes(destination(j)?.provider)?'Review questions':'Finish manually'):submissionsPaused(data)?'Review application':destination(j)?'Apply':'Download & apply'):inReview(j)?'Review materials':j.nextAction||'Prepare draft'
      return {j,cue,...scoreJob(j,weights)}
    })
    const priority = j => j===privateRole?(j.status==='Approved'?3:2):due(j,day) ? 0 : j.status==='Approved' ? 1 : inReview(j) ? 2 : 3
    const byScore = (a,b) => (b.score??-1) - (a.score??-1)
    // Use the timestamp of the recorded submission, keeping the Eastern calendar
    // date for display and weekly goal calculations.
    const latest = j => j.submittedAt || j.appliedOn || j.createdAt || j.discoveredOn || ''
    rows.sort((a,b)=>{
      if(filter.sort==='Latest') return latest(b.j).localeCompare(latest(a.j))
      const urgency=priority(a.j)-priority(b.j)
      if(urgency)return urgency
      if(due(a.j,day))return a.j.followUp.localeCompare(b.j.followUp)||byScore(a,b)
      return (a.j.priority||'Z').localeCompare(b.j.priority||'Z', 'en', {numeric:true}) ||
        (a.j.batchOrder??Infinity)-(b.j.batchOrder??Infinity) || byScore(a,b)
    })
    return orderRows(rows,filter.sort,opportunities)
  },[view,filter,jobs,weights,day,privateRole,privatePanel])
  const start = Math.max(0,Math.min(page, Math.ceil(list.length/pageSize)-1))*pageSize
  const filtered = !!(filter.stage || filter.source || filter.track || filter.q)
  function closeDialog(tracked=false) {
    setModal('')
    if(tracked===true&&!hub.saving&&leavePlanner()&&leaveReview())refresh()
  }
  const props = {practice,supervisedStatus,manualReview,oneReview,reviewRole,recoverAttempt,data,actor,busy,error,save,done,close:closeDialog}
  const title = view === 'Review' ? 'Application review' : view
  const stageOptions = view==='Today' ? ['Saved','Preparing','Approved','Due'] : view === 'Review' ? ['Saved','Preparing',...(privateRole?.status==='Approved'?['Approved']:[])] : [...stages,'Due']
  const shell = useRef<HTMLElement>(null)
  function turn(delta) {
    pageTo(start/pageSize + delta)
    shell.current?.focus({preventScroll:true})
    shell.current?.scrollIntoView({block:'start'})
  }
  return <ProfileContext.Provider value={account}><div className={s.app}>
    <header className={s.header}>
      <div className={s.frame}>
        <div className={s.brand}>
          <svg viewBox="0 0 36 36" height="34" width="34" aria-hidden="true">
            <rect width="36" height="36" rx="10" fill="#104c40"/>
            <path d="M5 26 15 8h4L9 26zM12 26 22 8l10 18h-4l-6-11-6 11z" fill="#e1fae9"/>
            <path d="m19 26 3-5 3 5z" fill="#efc578"/>
          </svg>Ascend
        </div>
        <nav className={s.nav} aria-label="Workspace">
          {tabs.map(tab=><button key={tab} disabled={lockedUI} aria-current={view===tab||['Pipeline','Archive'].includes(view)&&tab==='Applications'?'page':undefined} onClick={()=>go(tab)}>{tab}
            {tab==='Review' && counts.review>0 && <span>{counts.review}</span>}
          </button>)}
        </nav>
        <div className={s.user}>
          <span className={s.actor} title={actor}>{preview?'Local preview':actor}</span>
          <button className={s.icon} disabled={lockedUI} aria-label="Career profile" title="Career profile" onClick={()=>account.manage(true)}><Icon name="person"/></button>
          <button className={s.icon} disabled={lockedUI||!!hub.saving} aria-label="Refresh workspace" title="Refresh workspace" onClick={()=>{if(leavePlanner()&&leaveReview())refresh()}}><Icon name="refresh"/></button>
          <button className={s.icon} disabled={lockedUI} aria-label="Workspace settings" title="Workspace settings" onClick={()=>setModal('settings')}><Icon name="sliders"/></button>
          {!preview && <button className={s.icon} disabled={lockedUI} aria-label="Lock workspace" title="Lock workspace" onClick={()=>{if(leavePlanner())lock()}}><Icon name="lock"/></button>}
        </div>
      </div>
    </header>
    <main className={s.frame}>
      {!preview&&submissionsPaused(data)&&<div className={s.pauseBanner} role="status">
        <span><strong>Automated submissions paused</strong> Both of you can still prepare, review and record applications.</span>
        <button className={s.link} disabled={lockedUI} onClick={()=>setModal('settings')}>View settings</button>
      </div>}
      {!preview&&reviewRole==='applicant'&&readPosting&&<StrategyPreview profile={account.profile} readPosting={readPosting} disabled={lockedUI} visible={view==='Review'}/>}
      {preview && <div className={s.preview}>Local preview · Fictional data only. Changes stay in this browser.</div>}
      {careerAccess&&['Applications','Network','Insights','Archive'].includes(view)?
        <CareerHub key={view} {...{manualReview,hub,day,open,go,view,focus,toHub,counts,data}} />:
        (view==='Planner'||view==='Activity') && planAccess ? <>
        {error && !modal && <div className={s.error} role="alert">{error}</div>}
        <Planner activity={view==='Activity'} showActivity={(show:boolean)=>go(show?'Activity':'Planner')}
          history={planHistory} studyLinks={studyLinks} owner={owner} onDirty={setPlannerDirty} data={data} access={planAccess} openJob={open} preview={preview}/>
      </> : <>
      <div className={s.heading}>
        <div>
          <div className={s.eyebrow}>{view==='Today'?dayText(day,true):view==='Review'?'Drafts and decisions':'All opportunities'}</div>
          <h1>{title}</h1>
        </div>
        <div className={s.actions}>
          {view==='Pipeline'&&careerAccess&&<button className={s.btn} onClick={()=>go('Applications')}>All applications</button>}
          {view==='Review'&&careerAccess&&<button className={s.btn} disabled={lockedUI} onClick={()=>go('Archive')}>Submitted archive</button>}
          {view==='Today'&&<button className={s.btn} onClick={()=>go('Review')} disabled={lockedUI}>Daily applications <Icon name="arrow"/></button>}
          <button className={s.btn} onClick={()=>setModal('import')} disabled={lockedUI}><Icon name="upload"/>Import</button>
          <button className={s.btn} onClick={()=>open()} disabled={lockedUI}>Add role</button>
          <button className={s.primary} onClick={()=>setModal('links')} disabled={lockedUI}><Icon name="plus"/>Add job links</button>
        </div>
      </div>
      {error && !modal && <div className={s.error} role="alert">{error}</div>}
      {view==='Today' && <section className={s.overview} aria-label="Weekly activity">
        <button className={s.progress} onClick={()=>setModal('settings')} title="Adjust weekly goal">
          <span className={s.progTitle}>Applications this week <Icon name="edit" size={15}/></span>
          <span className={s.progNumber}><strong>{counts.submitted}</strong> submitted<span>Goal {goal.min}–{goal.max}</span></span>
          <span className={s.meter} aria-hidden="true" style={{'--start':goal.min/goal.max*100+'%', '--fill':Math.min(1,counts.submitted/goal.max)*100+'%', '--step':100/Math.min(60,goal.max)+'%'} as any}><i/></span>
        </button>
        <div className={s.stats}>
          <button onClick={()=>go('Review')}><Icon name="draft" size={19}/><b>{counts.review}</b>In review</button>
          <button onClick={()=>go('Today',{stage:'Approved'})}><Icon name="ready" size={19}/><b>{counts.ready}</b>Approved</button>
          <button onClick={()=>go('Today',{stage:'Due'})}><Icon name="bell" size={19}/><b>{counts.due}</b>Follow-ups due</button>
        </div>
      </section>}
      {view==='Today'&&planAccess&&<TodayGuide data={data} day={day} history={planHistory} disabled={lockedUI} go={()=>go('Planner')}/>}
      {view==='Today'&&careerAccess&&<Coach {...{hub,day,toHub}}/>}
      {view==='Review'&&draftAccess&&<DraftLibrary key={"library-"+owner} access={draftAccess} jobs={data.jobs} disabled={lockedUI}/>}
      {view==='Review'&&!preview&&privatePanel?.({Dialog,onSummary:setPrivateRole,show:()=>setModal('private'),open:modal==='private',close:()=>setModal('')})}
      {view==='Review'&&<p className={s.notice}>Open a draft to review its materials, employer questions and application together. {submissionsPaused(data)&&'Submission is paused.'}</p>}
      {(view!=='Review'||counts.review>0||privateRole)&&<section ref={shell} inert={view==='Review'&&lockedUI} tabIndex={-1} className={s.list} aria-label="Opportunities">
        <div className={s.listTop}>
          <h2>{view==='Today'?'Action queue':view==='Review'?'All drafts':'Roles'} <span>{number(list.length)}</span></h2>
          <button className={s.link} onClick={()=>setModal('settings')}><Icon name="sliders" size={16}/>Fit weights</button>
        </div>
        <div className={s.toolbar}>
          <div className={s.search}>
            <Icon name="search"/>
            <input type="search" placeholder="Search company or role" aria-label="Search company or role" value={filter.q} onChange={e=>change({q:e.target.value})}/>
          </div>
          <select aria-label="Filter by stage" value={filter.stage} onChange={e=>change({stage:e.target.value})}>
            <option value="">All stages</option>
            {stageOptions.map(opt=><option key={opt} value={opt}>{opt==='Due'?'Follow-ups due':opt}</option>)}
          </select>
          <select aria-label="Filter by track" value={filter.track} onChange={e=>change({track:e.target.value})}>
            <option value="">Both tracks</option>
            <option value="A">Immediate income</option><option value="B">Long-term career</option>
          </select>
          <select aria-label="Filter by source" value={filter.source} onChange={e=>change({source:e.target.value})}>
            <option value="">All sources</option>
            {sources.map(src=><option key={src}>{src}</option>)}
          </select>
          <SortMenu label="Sort roles" fields={Object.keys(opportunities).filter(k=>view==='Pipeline'?k!=='Next action':k!=='Applied')}
            order={filter.sort} change={sortRoles} defaults={[['Priority','Priority first'],['Latest','Newest first']]}/>
        </div>
        {filtered && <button className={s.clear} onClick={()=>go(view)}>Clear filters <Icon name="close" size={14}/></button>}
        {list.length ? <>
          <div className={s.tableHead} role="group" aria-label="Sort by column">
            {['Role / Company','Stage',view==='Pipeline'?'Applied / Follow-up':'Next action','Score'].map(label=>
              <SortHeading key={label} label={label} order={filter.sort} change={sortRoles} fallback={defaultOrder}/>)}
          </div>
          {list.slice(start,start+pageSize).map(({j,score,kind,cue})=>{
            const isDue=due(j,day)
            return <button type="button" key={j.id} className={s.row} onClick={()=>j===privateRole?setModal('private'):open(j)}>
              <span className={s.role}>
                <strong>{j.title}</strong>
                <small>{[j.company,trackName[j.track],j.source].filter(Boolean).join('  ·  ')}</small>
              </span>
              <span className={s.stage} data-stage={j.status}>{j.status}</span>
              <span className={s.next}>
                {view==='Pipeline'?<>{j.appliedOn?dayText(j.appliedOn):'—'}</>:<span>{cue}</span>}
                {view!=='Pipeline'&&!isDue&&(j.priority||j.effortMinutes)&&<small>{[j.priority,j.effortMinutes?j.effortMinutes+' min':null].filter(Boolean).join(' · ')}</small>}
                {j.status!=='Closed' && j.followUp && <small className={isDue?s.due:''}>{view==='Pipeline'?'Follow up · ':''}{j.followUp===day?'Today':dayText(j.followUp)}</small>}
              </span>
              <span className={s.score}>{score!=null && <strong>{score.toFixed(1)}</strong>}<small>{kind}</small></span>
              <Icon name="right"/>
            </button>
          })}
          <div className={s.pages}>
            <span>{number(start+1)}–{number(Math.min(list.length,start+pageSize))} of {number(list.length)}</span>
            {view==='Today' && <button className={s.link} onClick={()=>go(careerAccess?'Applications':'Pipeline')}>View pipeline <Icon name="arrow"/></button>}
            {list.length>pageSize && <div className={s.actions}>
              <button className={s.btn} aria-label="Previous page" disabled={!start} onClick={()=>turn(-1)}><Icon name="left"/></button>
              <button className={s.btn} aria-label="Next page" disabled={start+pageSize>=list.length} onClick={()=>turn(1)}><Icon name="right"/></button>
            </div>}
          </div>
        </> : <div className={s.empty}>
          <span><Icon name={filtered?'search':view==='Review'?'ready':'inbox'} size={26}/></span>
          <h3>{filtered?'No matching roles':view==='Review'?'No drafts to review':jobs.length?'Your queue is clear':'Start with an opportunity'}</h3>
          <p>{filtered?'Try a different search or clear your filters.':view==='Review'?'Save a role as Preparing or add materials to start a review.':'Add a role or import a shortlist to start preparing applications.'}</p>
          {filtered ? <button className={s.btn} onClick={()=>go(view)}>Clear filters</button> :
            view==='Review'||jobs.length ? <button className={s.link} onClick={()=>go(careerAccess?'Applications':'Pipeline')}>View pipeline ({number(jobs.length)}) <Icon name="arrow"/></button> :
              <button className={s.btn} onClick={()=>setModal('import')}>Import shortlist <Icon name="arrow"/></button>}
        </div>}
      </section>}
      {view==='Review'&&<details className={s.batchTools} open={queueLinks.length>0||undefined}>
        <summary>Batch tools · Daily applications</summary>
      <DailyQueue key={day} linkIds={queueLinks} {...{threads,setThreads,data,actor,profile,day,save,open,readPosting,applySelected,checkForm,busy,prepare}}/>
      </details>}
      </>}
      <div role="status" className={(message||busy)&&!modal?s.toast:''}>{!modal&&(busy?'Updating workspace…':message)}</div>
    </main>
    {modal==='settings' && <Settings {...props} preview={preview} profile={profile}/>}
    {modal==='links' && <JobLinks {...props} Dialog={Dialog} hasHistory={!!careerAccess} hub={hub} readPosting={readPosting}
      viewQueue={ids=>{if(go('Review')){setModal('');focusLinks(ids)}}}/>}
    {modal==='import' && <Import {...props}/>}
    {modal==='role' && <Role {...props} personal={personal} threads={threads} setThreads={setThreads} revision={revision} checkForm={checkForm} readPosting={readPosting} profile={profile} original={role} applyNow={applyNow} initialTab={revision?'Materials':role?.status==='Approved'?'Apply':view==='Review'?'Materials':'Role'}/>}
    {account.open&&<ProfileDialog {...{Dialog,preview,actor}}/>}
  </div></ProfileContext.Provider>
}

function Dialog({title,subtitle,close,children,footer,busy,error,wide=false,tabs,dismiss='Cancel'}:any){
  const {alert:spendingAlert}=useHosted()
  const titleId=useId()
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  return <dialog ref={ref} className={wide?s.wide:s.modal} aria-labelledby={titleId} onCancel={e=>{e.preventDefault(); if(!busy)close()}}>
    <div className={s.inside}>
      <div className={s.modalTop}>
        <div><div className={s.eyebrow}>{subtitle}</div><h2 id={titleId}>{title}</h2></div>
        <button disabled={busy} className={s.icon} aria-label="Close dialog" onClick={close}><Icon name="close" size={21}/></button>
      </div>
      {tabs}
      {spendingAlert}
      <div className={s.scroll}>{children}</div>
      {error && <div className={s.error} role="alert">{error}</div>}
      <div className={s.footer} aria-busy={busy}>
        <button className={s.btn} onClick={close} disabled={busy}>{dismiss}</button>
        {footer}
      </div>
    </div>
  </dialog>
}

function Sliders({values,set,parts=null}:any){
  return <div className={s.sliders}>
    {Object.keys(fields).map(k=><label key={k}><span>{fields[k]} <b>{values[k]}</b>
      {parts && <small>{Number(parts[k]||0).toFixed(1)} pts</small>}</span>
      <input type="range" min="0" max="100" value={values[k]} onChange={e=>set({...values,[k]:+e.target.value})}/>
    </label>)}
  </div>
}
function Settings({data,busy,error,save,close,done,actor,preview,profile}:any) {
  const original=data.linkCriteria||defaultCriteria
  const [criteria,change]=useState(original)
  const validCriteria=Object.entries({minSalary:10000000,years:100}).every(([k,limit])=>{
    const value=criteria[k]
    return value===''||Number.isInteger(+value)&&+value>=0&&+value<=limit
  })
  const [paused,setPaused]=useState(()=>submissionsPaused(data))
  const [goal,target] = useState(data.goal)
  const [email,setEmail]=useState(data.applicationEmail||'')
  const [weights,tune] = useState(data.weights)
  const valid=Number.isInteger(goal.min)&&goal.min>=1&&Number.isInteger(goal.max)&&goal.max>=goal.min
  const weighted=Object.values(weights).some(Boolean)
  async function commit(){
    const setting=preview?{}:{automatedSubmissionsPaused:submissionsPaused(data)||paused}
    const adjusted=criteria===original?data:updateCriteria(data,criteria)
    if(await save({...adjusted,weights,goal,applicationEmail:email,...setting}))done('Workspace settings saved')
  }
  return <Dialog title="Workspace settings" subtitle="Shared preferences" {...{close,busy,error}}
    footer={<button className={s.primary} disabled={busy||!valid||!validCriteria||!weighted||!!email&&!validEmail(email)} onClick={commit}>Save settings</button>}>
    {!preview && <p>Signed in as <strong>{actor}</strong></p>}
    {!preview&&<>
      <label className={s.confirm}><input type="checkbox" role="switch" aria-describedby="pause-help"
        checked={paused} disabled={busy||submissionsPaused(data)} onChange={e=>setPaused(e.target.checked)}/>Pause automated submissions</label>
      <p id="pause-help">{submissionsPaused(data)?'Submissions are paused for both members. Resuming requires a separate workspace release.':'Each send requires separate approval. Pausing stops new submissions for both members. A submission in progress may finish.'}</p>
    </>}
    <div><ProfileLink label="Manage my private career profile"/></div>
    <label>Application email<input type="email" placeholder="Use the candidate’s profile or résumé" value={email} onChange={e=>setEmail(e.target.value.trim())}/></label>
    <p>This is the default for new résumés. Approved files keep the email you reviewed. Your sign-in stays the same.</p>
    {email&&!validEmail(email)&&<p role="alert">Enter a valid email address.</p>}
    <h3>Weekly goal</h3>
    <p>Submitted applications from Monday to Sunday, Eastern time.</p>
    <div className={s.pair}>{['min','max'].map(k=><label key={k}>{k==='min'?'Minimum':'Target'}
      <input type="number" min={1} step={1} value={goal[k]||''} onChange={e=>target({...goal,[k]:+e.target.value})}/>
    </label>)}</div>
    {!valid&&<p role="alert">Enter whole numbers starting at 1. The target must meet or exceed the minimum.</p>}
    <LinkPreferences {...{criteria,change,profile}}/>
    {!validCriteria&&<p role="alert">Use whole numbers from 0 to 100 for experience and 0 to 10,000,000 for annual pay.</p>}
    <h3>Fit weights</h3>
    <p>Weights scale to 100% across automatic and manual ratings. Imported source scores stay separate.</p>
    <Sliders values={weights} set={tune}/>
    {!weighted&&<p role="alert">Choose at least one positive weight.</p>}
  </Dialog>
}

function Import({data,actor,busy,error,save,close,done}:any){
  const [rows,show]=useState<any[]>([])
  const [selected,choose]=useState<Set<number>>(new Set())
  const [issue,report]=useState('')
  const [reading,read]=useState(false)
  const [filter,showKind]=useState('')
  const newRows=()=>new Set(rows.flatMap((r,i)=>r.kind==='new'?[i]:[]))
  const labels={ new:'New',possible:'Check first',duplicate:'Duplicate',invalid:'Invalid' }
  async function inspect(file: File){
    if(!file)return
    report('');read(true);show([]);choose(new Set());showKind('')
    try{
      if(file.size>5_000_000)throw Error('Please split this file into batches under 5 MB.')
      const result=previewImport(await file.text(),data.jobs)
      if(!result.length)throw Error('No roles found in this file.')
      show(result)
      choose(new Set<number>(result.flatMap((r,i)=>r.kind==='new'?[i]:[])))
    }catch(e){report(e.message || 'Could not read the file.')}
    finally{read(false)}
  }
  async function commit(){
    report('')
    try{
      const jobs=rows.filter((r,i)=>selected.has(i)).map(r=>r.job)
      const next=importSelected(data,jobs,actor)
      if(await save(next))done('Imported '+jobs.length+(jobs.length===1?' role':' roles'),jobs.some(hasText)?'Review':'Today')
    }catch(e){report(e.message)}
  }
  return <Dialog wide title="Import opportunities" subtitle="Shortlist preview" {...{busy,close}} error={issue||error}
    footer={<button className={s.primary} disabled={busy||!selected.size||reading} onClick={commit}>Import {selected.size} selected</button>}>
    <label>JSON or CSV file<input type="file" disabled={busy||reading} accept=".csv,.json" onChange={e=>inspect(e.target.files?.[0])}/></label>
    <p>Include company and title for each role. Up to 500 roles and 5 MB per file. Roles with drafts go to Review. Other roles start as Saved. Existing applications stay unchanged.</p>
    {reading && <p role="status">Checking your file…</p>}
    {!!rows.length && <>
      <div className={s.tabs}>
        {['',...Object.keys(labels)].map(k=><button key={k} aria-pressed={filter===k} onClick={()=>showKind(k)}>{k?labels[k]:'All'} · {rows.filter(r=>!k||r.kind===k).length}</button>)}
      </div>
      <div className={s.importBar}>
        <button className={s.link} onClick={()=>choose(newRows())}>Select new only</button>
        <button className={s.link} onClick={()=>choose(new Set())}>Deselect all</button>
      </div>
      <p>Review flagged roles individually. Duplicates and invalid rows are blocked.</p>
      {rows.map(({job,kind,reason},i)=>filter&&filter!==kind ? null :
        <label key={i} className={s.importRow}>
          <input type="checkbox" disabled={busy||!['new','possible'].includes(kind)} checked={selected.has(i)} onChange={e=>{
            const next=new Set(selected)
            if(e.target.checked)next.add(i)
            else next.delete(i)
            choose(next)
          }}/>
          <span><b>{[job?.company,job?.title].filter(Boolean).join(' · ')||'Row '+(i+1)}</b>
            <small>{[job?.priority,job?.location,job?.reqId,job?.source].filter(Boolean).join(' · ')}</small>
            {hasText(job)&&<small>Draft for review · {Object.keys(materials).filter(k=>job[k]?.trim()).map(k=>materials[k]).join(' + ')}</small>}
            {reason&&<small>{reason}</small>}
          </span>
          <span className={s.stage} data-stage={kind}>{labels[kind]}</span>
        </label>)}
    </>}
  </Dialog>
}

function Posting({url}) {
  const href=safeUrl(url)
  return href?<a className={s.link} href={href} target="_blank" rel="noopener noreferrer">Open posting <Icon name="out" size={15}/></a>:null
}

function Role({practice,supervisedStatus,manualReview,oneReview,reviewRole,personal,recoverAttempt,threads,setThreads,revision,data,actor,busy,error,save,close,done,original,initialTab,profile,readPosting,applyNow,checkForm}:any) {
  const [job,edit]=useState<any>(()=>({
    ...blankJob(),...original,...revision,
    ...(revision&&original?.tailoring?{tailoring:{...original.tailoring,edited:true}}:{}),
    ratings:{...blankJob().ratings,...original?.ratings},
    unrated:original?.ratings ? Boolean(original.unrated) : true
  }))
  const [section,select]=useState(initialTab)
  const [issue,report]=useState('')
  const [dirty,setDirty]=useState(!!revision)
  const [date,chooseDate]=useState(()=>today())
  const [confirmed,confirmSubmit]=useState(false)
  const [reported,setReported]=useState('')
  const [externalAppliedBy,setExternalAppliedBy]=useState('')
  const [externalReported,setExternalReported]=useState('')
  const [copied,copyLabel]=useState('')
  const submitted=original && isSubmitted(original)
  const locked=Boolean(original?.submittedAt)
  const versions=job.versions||[]
  const last=versions[versions.length-1]
  const approved=original?.status==='Approved' && job.status==='Approved'
  const revised=approved&&['title','company','url','reqId',...Object.keys(materials)].some(k=>job[k]!== (original[k]??''))
  // Keep the receipt visible until dismissal. Reload from the server once
  // when the confirmed job closes, never increment counters optimistically.
  const tracked=useRef(false)
  const reviewEndpoint=manualReview?.ids.includes(original?.id)?async(...args:any[])=>{
    const result=await manualReview.request(...args)
    if(args[0]==='approveOnce'&&result.detail==='verified')tracked.current=true
    return result
  }:undefined
  const canSubmit=!!reviewEndpoint||approved&&!revised
  const canRecordExternal=!submitted&&!lockedRun(original)&&original?.dispatch?.state!=='confirmed'
  const fit=scoreJob(job,data.weights)
  const allowTailor=!submitted && job.status!=='Closed'&&!lockedRun(job)
  const flow=useDraftFlow({original,job,data,actor,checkForm,profile})
  const prior=previousAttempt(original)
  const note=useEvidence(original,flow,actor,personal)
  const mayRecord=!prior||note.available&&(flow.same||note.renewed&&!revised)&&note.status==='received'&&!note.waiting
  const tabs=flow.renewing?steps.slice(1):flow.active?[...steps,'Role',...(allowTailor?['Tailor']:[]),'Fit','Versions',...(canRecordExternal?['External submission']:[])]:['Role',...(allowTailor?['Tailor']:[]),'Materials','Fit',...(versions.length?['Versions']:[]),...(canSubmit?reviewEndpoint||lockedRun(original)||note.renewed?['Apply']:['Apply','Submission']:[]),...(canRecordExternal?['External submission']:[])]
  const [newMatch,match]=useState('')
  const top=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(top.current) top.current.parentElement.scrollTop=0
  },[section])
  const [loading,setLoading]=useState(false)
  const [problem,setProblem]=useState('')
  const [paste,setPaste]=useState<string|null>(null)
  const request=useRef<AbortController|null>(null)
  const kind=descriptionKind(job)
  const source=publicPosting(job.url)
  const partial=kind==='summary'||kind==='empty'||kind==='short'
  const canRead=allowTailor&&source&&readPosting&&job.company.trim()&&job.title.trim()&&partial
  const staged=kind==='full'&&job.description!==original?.description
  const pending=loading||paste!==null
  useEffect(()=>{
    if(!flow.active||!canRead||job.postingInfo?.kind==='edited')return
    const timer=setTimeout(()=>void retrieve(),0)
    return ()=>clearTimeout(timer)
  },[original])
  useEffect(()=>()=>request.current?.abort(),[])
  function stopRead(){
    request.current?.abort()
    request.current=null
    setLoading(false)
  }
  async function retrieve(){
    if(!canRead||request.current||busy||paste!==null)return
    const controller=new AbortController()
    request.current=controller
    setLoading(true);setProblem('');report('')
    try{
      const full=await readPosting(source.url,controller.signal)
      if(controller.signal.aborted)return
      try{edit(capturePosting(job,full));setDirty(true)}
      catch{setProblem('The returned role or employer did not match. Check the link before pasting.')}
    }catch{
      if(!controller.signal.aborted)setProblem('Ascend couldn’t verify a full posting at this link. Open the posting to check it or paste the full text.')
    }finally{
      if(request.current===controller)stopRead()
    }
  }
  function usePaste(){
    try{
      edit(pastePosting(job,paste))
      setDirty(true);setPaste(null);setProblem('');report('')
    }catch(e){report(e.message)}
  }
  function move(tab) {
    if(note.renewed&&tab==='Submission')tab='External submission'
    if(section===tab)return
    if(flow.active&&tab===steps[2]){
      if((!flow.canPreview&&!flow.incomplete)||section!==steps[1])return
      if(flow.canPreview)flow.confirm()
    }else if(flow.active)flow.invalidate()
    if(tab==='Tailor'&&section!=='Tailor'&&!problem&&paste===null&&job.postingInfo?.kind!=='edited')void retrieve()
    select(tab);report('');copyLabel('');confirmSubmit(false)
  }
  function patch(values) {
    if(request.current)stopRead()
    if(flow.active&&'answers' in values&&values.answers!==job.answers){
      report('Edit employer answers in Employer questions so the preview uses the same responses.')
      return
    }
    if(['description','url','company','title','reqId'].some(k=>k in values)){
      setProblem('')
      if(kind==='full'||'description' in values){
        values={...values,postingInfo:{kind:'edited'},descriptionKind:undefined}
      }
    }
    edit(current=>({...current,...values,...(!values.tailoring&&current.tailoring&&Object.keys(values).some(k=>['resume','coverLetter','title','company','description'].includes(k))?{tailoring:{...current.tailoring,edited:true}}:{})}))
    setDirty(true);report('');copyLabel('');match('')
  }
  function cancel() { if((!dirty&&!paste&&!flow.edited) || window.confirm('Discard your unsaved changes?')){stopRead();close(tracked.current)} }
  const manualMaterials=!flow.held&&!flow.renewing&&flow.active&&flow.same&&!flow.reading&&!flow.canPreview&&
    (section===steps[0]||section===steps[1])&&materialsFallback(flow.check)
  async function commit(action='save'){
    if(pending||busy)return
    if(['approve','materials'].includes(action)&&!canApprove)return
    if(prior&&(action==='recordExternal'&&!mayRecord||action==='approve'&&(!flow.held||note.reason)))return
    if(flow.renewing&&(action!=='approve'||!flow.same||dirty))return
    if(action==='materials'&&(!manualMaterials||!canApprove||!hasText(job)||flow.edited))return
    if(flow.active&&action==='approve'&&(!flow.rendered||section!==steps[2]||!currentProof(flow.screen)))return
    if(flow.edited&&!flow.same&&action==='save'){
      report('This role or attachment changed. Restore the original details before saving its answers.')
      return
    }
    report('')
    if(!job.company.trim()||!job.title.trim()||job.url&&!safeUrl(job.url)) {
      move('Role')
      report(!job.company.trim()||!job.title.trim()?'Enter a company and job title.':'Check the posting URL. Include https:// or http://.')
      return
    }
    try {
      if(!job.id && !newMatch){
        const found=matchJob(job,data.jobs)
        if(found.kind==='possible'){match(found.reason||'A similar role is already in your pipeline.');return}
      }
      const rated=job.autoFit&&!submitted&&['description','pay','title','location'].some(k=>job[k]!==original?.[k])?withFit(job,data.linkCriteria):job
      const draft=['submit','recordExternal'].includes(action)?{...rated,appliedOn:date}:
        flow.active&&section===steps[2]&&flow.ready?{...rated,answers:flow.review.draft.answers}:
        flow.edited&&flow.same?{...rated,answers:answerText(original,flow.check)}:rated
      if(action==='approve'&&flow.active)requireDraftReview(data,original,draft,flow.check,actor,flow.review)
      let next=flow.renewing?renewedApproval(data,draft,actor,flow.check):saveJob(data,draft,actor,action==='materials'?'approve':action,action==='recordExternal'?externalReported:reported,externalAppliedBy)
      if(flow.active&&action==='approve')next=bindReview(next,job.id,flow.review)
      const proof=prior&&['approve','recordExternal'].includes(action)?{...note.proof,draft}:undefined
      if(await save(next,proof)){
        if(action==='recordExternal')done('External application recorded','Pipeline')
        else if(action==='submit')done('Submission recorded','Pipeline')
        else if(action==='materials')done('Materials approved · Reopen for PDF downloads. Nothing sent.')
        else if(action==='approve'&&flow.active)done(flow.renewing?'Application review saved · Nothing sent':'Materials approved · Nothing sent')
        else if(action==='approve')done(submissionsPaused(data)?'Approved · Automated submissions paused':'Approved · Ready to apply','Today')
        else done(revised?'New draft saved. Approval cleared.':'Role saved', !original?'Today':undefined)
      }
    }catch(e){report(e.message)}
  }
  async function copy(k){
    try{await navigator.clipboard.writeText(job[k]);copyLabel(k)}
    catch{report('Clipboard access is blocked. Select the text to copy it manually.')}
  }
  function field(k:string,label:string,rows=0,hidden=false){
    const props={value:job[k]??'',onChange:e=>patch({[k]:e.target.value}),readOnly:hidden}
    return <label key={k}>{label}{rows?<textarea {...props} rows={rows}/>:<input {...props} required={['company','title'].includes(k)}/>}</label>
  }
  const statusOptions=submitted ? ['Applied','Interview','Offer','Closed'] : original?.status==='Approved' ? ['Approved','Closed'] : ['Saved','Preparing','Closed']
  const applicantStep=reviewRole==='helper'&&flow.check?.questions?.some(requiresApplicant)
  const authorized=mayApprove(reviewRole,flow.active&&flow.ready&&flow.rendered&&!dirty&&!applicantStep,prior)
  const canApprove=authorized&&(!prior||flow.held&&!note.reason)&&!submitted && job.status!=='Closed' && (!canSubmit||flow.renewing)
  const posting=allowTailor&&(job.url||job.description||section==='Tailor')&&(partial||kind==='full'||section==='Tailor'||pending)&&
    <section className={s.posting} aria-label="Job posting">
      <div className={s.inline}>
        <b role="status">{loading?'Checking the full posting…':kind==='full'?'Full job description':kind==='summary'?'Summary only':kind==='empty'?'No job description':kind==='short'?'Short description':'Job description'}</b>
        {section!=='Role'&&<Posting url={job.url}/>}
      </div>
      {loading?<button className={s.link} onClick={stopRead}>Stop checking</button>:kind==='full'?<>
        <p>{job.postingInfo?.kind==='retrieved'?'Retrieved from '+source?.host+' · '+new Date(job.postingInfo.checkedAt).toLocaleDateString():job.postingInfo?.kind==='pasted'?'Pasted manually':'Imported as full'}{staged?' · Unsaved':''}</p>
        {hasText(job)&&job.tailoring===original?.tailoring&&job.tailoring?.descriptionKind!=='full'&&<p>Existing materials haven’t been regenerated. Use Tailor to create a new draft.</p>}
        {section==='Tailor'&&<details><summary>Read full posting</summary><div className={s.draftText}>{job.description}</div></details>}
        {job.sourceSummary&&<details><summary>Original source text</summary><div className={s.draftText}>{job.sourceSummary}</div></details>}
      </>:paste!==null?<>
        <label>Full posting, including qualifications<textarea autoFocus rows={6} value={paste} onChange={e=>setPaste(e.target.value)}/></label>
        <div className={s.inline}><button className={s.btn} onClick={()=>{setPaste(null);report('')}}>Cancel paste</button>
          <button className={s.primary} disabled={!paste.trim()} onClick={usePaste}>Use pasted posting</button></div>
      </>:<>
        {problem?<p className={s.caution} role="alert">{problem}</p>:partial&&<p>{canRead&&job.postingInfo?.kind!=='edited'&&section!=='Tailor'?'Tailor checks the posting automatically.':'Check the source and paste the full text before approval.'}</p>}
        {section==='Tailor'&&job.description&&<details><summary>Read current text</summary><div className={s.draftText}>{job.description}</div></details>}
        <div className={s.inline}>
          {canRead&&<button className={s.btn} disabled={busy} onClick={retrieve}>{problem?'Retry posting':'Get full posting'}</button>}
          <button className={s.link} disabled={busy} onClick={()=>setPaste('')}>Paste full posting</button>
        </div>
      </>}
    </section>
  const footer=<>
    {flow.active&&steps.includes(section)?<>
      {section!==steps[0]&&(!flow.renewing||section===steps[2])&&<button className={s.btn} disabled={busy} onClick={()=>move(section===steps[2]?steps[1]:steps[0])}>Back</button>}
      {!flow.renewing&&section!==steps[2]&&<button className={s.btn} disabled={busy||pending||flow.reading&&flow.edited} onClick={()=>commit()}>Save draft</button>}
      {section===steps[0]?<button className={s.primary} disabled={busy||pending} onClick={()=>move(steps[1])}>Review questions</button>:
       section===steps[1]?<button className={s.primary} disabled={busy||pending||(!flow.canPreview&&!flow.incomplete)} onClick={()=>move(steps[2])}>{flow.incomplete?'Review available materials':'Review exact application'}</button>:
       flow.held&&!flow.ready?<button className={s.btn} disabled={busy||pending||!flow.same} onClick={()=>commit()}>Save draft</button>:
       <>{!flow.renewing&&<button className={s.btn} disabled={busy||!flow.ready} onClick={()=>commit()}>Save draft</button>}
       <button className={s.primary} disabled={busy||!flow.rendered||!canApprove} onClick={()=>commit('approve')}>Approve only</button></>}
    </>:section==='External submission'?<button className={s.primary} disabled={busy||pending||!mayRecord||!confirmed||!date||!externalAppliedBy.trim()} onClick={()=>commit('recordExternal')}>Record external application</button>:section==='Apply'?<><button className={s.btn} disabled={busy} onClick={()=>move('Role')}>Role details</button></>:section==='Tailor' ? <>{staged&&<button className={s.btn} disabled={busy||pending} onClick={()=>commit()}>Save role</button>}<button className={s.btn} disabled={busy||pending} onClick={()=>move('Materials')}>Back to materials</button></> : section==='Submission' ?
      <button className={s.primary} disabled={busy||pending||!confirmed||!date||lockedRun(original)} onClick={()=>commit('submit')}>Mark as Applied</button> :
      <>
        <button className={section==='Materials'&&canApprove||canSubmit?s.btn:s.primary} disabled={busy||pending} onClick={()=>commit()}>{newMatch?'Save anyway':'Save'}</button>
        {section==='Materials' && canApprove && <button className={s.primary} disabled={busy||pending||!hasText(job)} onClick={()=>commit('approve')}>{newMatch?'Approve despite match':'Approve only'}</button>}
        {canSubmit && <button className={s.primary} disabled={busy||pending} onClick={()=>move('Apply')}>Review application</button>}
      </>}
  </>
  return <Dialog wide title={original ? original.title:'Add role'} subtitle={original?original.company+' · '+original.status:'New opportunity'}
    busy={busy} error={issue||newMatch||error} close={cancel} footer={footer}
    tabs={<ReviewSteps {...{tabs,section,move}} disabled={pending||busy} ready={section===steps[2]||section===steps[1]&&(flow.canPreview||flow.incomplete)}/>}>
    <div ref={top}/>{reviewEndpoint&&section==='Materials'&&<p>Open Review application for the latest private draft. This tab shows the workspace copy.</p>}
    {(flow.held||note.renewed)&&<div className={s.caution} role="status">
      <strong>Review only · Previous attempt on file</strong>
      <p>Version {original.dispatch.version} stopped for {original.dispatch.reason==='changed'?'a changed posting or form':'employer questions'}. Saving or approving keeps that record. Ascend will not retry. Check for an earlier submission before taking any action.</p>
      {original.nextAction&&<p>{original.nextAction}</p>}
      <EarlierAttempt {...{note,original,busy,move}}/>
      {!reviewEndpoint&&note.renewed&&!dirty&&section==='Apply'&&<OneTimeReview job={original} {...{data,note,actor,busy,checkForm,applyNow}}/>}
    </div>}
    {manualMaterials&&canApprove&&<div className={s.notice}>
      <p>The employer form needs a manual step. You can approve the materials and reopen this role to download PDFs. The form stays unconfirmed and nothing is sent.</p>
      {flow.edited&&<p>Save your answer edits and reopen the draft first.</p>}
      <button className={s.btn} disabled={busy||pending||!hasText(job)||flow.edited} onClick={()=>commit('materials')}>Approve materials only</button>
    </div>}
    {flow.active&&reviewRole==='helper'&&<p className={s.notice}>Shared review · You are reviewing for the applicant. Check the applicant’s contact and answers. Your approval is recorded under {actor}. Only the applicant can complete personal declarations or resolve a prior attempt.</p>}
    {flow.active&&applicantStep&&<p className={s.caution}>The applicant needs to review and complete this personal step.</p>}
    {flow.active&&reviewRole==='helper'&&dirty&&<p className={s.notice}>Save your changes and reopen the draft before approving.</p>}
    {flow.active&&reviewRole==='member'&&<p className={s.notice}>The applicant or designated helper must approve this review.</p>}
    {flow.renewing&&section===steps[1]&&<p className={s.notice}>Your previous approval covers the materials. Review the answers to save a new version. Nothing is sent.</p>}
    {!flow.renewing&&flow.edited&&section!==steps[2]&&<p className={s.notice}>Saving this draft includes your edited answers in the shared workspace.</p>}
    {job.priorFlag && <p className={s.caution}><b>Check first</b> · {job.priorFlag}</p>}
    {revised && <p className={s.notice}>Changing this version clears approval. Review the revised materials before applying.</p>}
    {section==='Role' && <>
      {(job.priority || job.effortMinutes) && <p>{[job.priority,job.effortMinutes?job.effortMinutes+' min estimated effort':''].filter(Boolean).join(' · ')}</p>}
      <div className={s.pair}>{field('company','Company',0,locked)}{field('title','Job title',0,locked)}</div>
      <div className={s.pair}>
        <label>Stage<select disabled={pending} value={job.status} onChange={e=>patch({status:e.target.value})}>
          {statusOptions.map(t=><option key={t}>{t}</option>)}
        </select></label>
        <label>Track<select value={job.track||''} onChange={e=>patch({track:e.target.value})}>
          <option value="">Unassigned</option><option value="A">Immediate income</option><option value="B">Long-term career</option>
        </select></label>
      </div>
      <div className={s.inline}><span>Posting URL</span><Posting url={job.url}/></div>
      <input aria-label="Posting URL" type="url" placeholder="https://" value={job.url||''} readOnly={locked} onChange={e=>patch({url:e.target.value})}/>
      <div className={s.pair}>
        {field('nextAction','Next action')}
        <label>Follow up on<input type="date" value={job.followUp||''} onChange={e=>patch({followUp:e.target.value})}/></label>
      </div>
      {submitted && <label>Applied on<input type="date" max={today()} readOnly={locked} value={job.appliedOn||''} onChange={e=>patch({appliedOn:e.target.value})}/></label>}
      {job.externalSubmission&&<p className={s.notice}>Applied externally by <b>{job.externalSubmission.appliedBy}</b> · Recorded by {job.externalSubmission.recordedBy} · {stamp(job.externalSubmission.recordedAt)}. Submitted materials were not verified by Ascend.</p>}
      {field('notes','Notes',3)}
      <div className={s.pair}>{field('source','Source')}{field('reqId','Requisition ID',0,locked)}</div>
      <div className={s.pair}>{field('location','Location')}{field('pay','Compensation')}</div>
      {posting}
      {field('description','Job description',5)}
      {!submitted&&<div className={s.inline}>
        <button className={s.link} disabled={pending} onClick={()=>move('Materials')}>Review materials <Icon name="arrow"/></button>
        {allowTailor&&<button className={s.primary} disabled={pending||busy} onClick={()=>move('Tailor')}>Tailor application</button>}
        {canRecordExternal&&<button className={s.link} disabled={pending||busy} onClick={()=>move('External submission')}>Already applied externally?</button>}
      </div>}
    </>}
    {['Materials','Tailor'].includes(section)&&posting}
    {allowTailor&&section==='Tailor'&&!pending&&<Tailor readPosting={readPosting} job={job} profile={profile} applicationEmail={data.applicationEmail}
      useDraft={delta=>{patch(delta);move('Materials')}}/>}
    {flow.active&&personal&&(!prior||note.available)&&<div hidden={section!==steps[0]&&section!==steps[1]}>
      <PersonalPreferences {...{flow,original,personal,busy}} questions={section===steps[1]}/>
    </div>}
    {flow.active&&section===steps[1]&&<DraftQuestions {...{flow,original,readPosting,busy}}/>}
    {flow.active&&section===steps[2]&&<DraftPreview {...{flow,data}}/>}
    {section==='Materials'&& <>
      {flow.active&&<><p role="status" className={s.notice}>{flow.message}</p>
        {job.answers&&<details><summary>Saved draft answers</summary><p className={s.pre}>{job.answers}</p></details>}</>}
      {allowTailor&&<div className={s.inline}><h3>Application materials</h3><button className={s.link} disabled={pending||busy} onClick={()=>move('Tailor')}>Tailor application <Icon name="arrow"/></button></div>}
      {allowTailor&&job.id&&(job.resume||job.coverLetter)&&<ApplicationChat {...{job,threads,setThreads,profile,readPosting}} disabled={busy||pending} onUse={patch}/>}
      {revision&&<p className={s.notice}>Your revision is in the editor. Check it before saving. Cancel to keep the previous version.</p>}
      <Trace trace={job.tailoring}/>
      {submitted ? <p className={s.notice}>{job.externalSubmission?'External application. Any saved drafts below were not verified as submitted.':hasText(job)?'Submitted materials are locked.':'There are no materials attached to this historical record.'}</p> :
        <p className={s.notice}>{canSubmit?'Approved by '+(last?.approvedBy||'a reviewer')+'. Edits require fresh approval.':'Add a résumé, cover letter or answers to approve a version. Approve only saves the decision without sending.'}</p>}
      {['strengths','gaps','positioning','description'].some(k=>job[k])&&
        <details><summary>Role and tailoring notes</summary>
          {Object.entries({strengths:'Strengths',gaps:'Gaps',positioning:'Positioning',description:'Job description'}).map(([k,label])=>job[k]&&<div key={k}><b>{label}</b><p className={s.pre}>{job[k]}</p></div>)}
        </details>}
      {Object.entries(materials).filter(([k])=>!flow.active||k!=='answers').map(([k,label])=>(!submitted || job[k])&& <div key={k}>
        <div className={s.inline}><span>{label}</span>{job[k]&&<button className={s.link} onClick={()=>copy(k)}>{copied===k?'Copied':'Copy'}</button>}</div>
        <textarea aria-label={label} rows={k==='resume'?8:5} value={job[k]||''} readOnly={submitted} onChange={e=>patch({[k]:e.target.value})}/>
        {allowTailor&&<ReviewAI {...{readPosting,job,profile,label}} field={k} value={job[k]||''} disabled={busy||pending} onUse={text=>patch({[k]:text})}/>}
      </div>)}
      {reviewRole==='applicant'&&!submitted&&original&&!hasAttempt(original)&&applyNow&&!dirty&&!pending&&<SingleDelivery {...{data,profile,applyNow,done,busy}} job={original}/>}
      {!submitted&&!hasAttempt(original)&&applyNow&&!submissionsPaused(data)&&dirty&&destination(job)&&<p className={s.notice}>Save changes, then reopen the saved version to approve and apply.</p>}
    </>}
    {section==='Fit' && <>
      <div className={s.inline}><h3>{fit.kind==='Unrated'?'Unrated':fit.kind+' score · '+fit.score.toFixed(1)}</h3>
        {fit.kind==='Fit'&&<button className={s.link} onClick={()=>patch({unrated:true,autoFit:null})}>Clear rating</button>}</div>
      {job.autoFit&&<><p>Automatic match against shared job criteria. Moving a slider switches to a manual rating.</p><FitExplanation job={job}/></>}
      {!submitted&&job.description.trim()&&job.title.trim()&&<button className={s.link} onClick={()=>{
        const {ratings,autoFit}=withFit(job,data.linkCriteria)
        patch({ratings,autoFit,unrated:false})
      }}>Score with shared criteria</button>}
      <p>Adjust each factor from 0 to 100. Manual ratings use your shared fit weights. Leave unknowns at 50.</p>
      {job.sourceScore!=null&&fit.kind==='Fit'&& <p>Original source score · {job.sourceScore}</p>}
      <Sliders values={job.ratings} set={ratings=>patch({ratings,unrated:false,autoFit:null})} parts={fit.kind==='Fit'?fit.contributions:null}/>
      {field('strengths','Strengths',3)}
      {field('gaps','Gaps to review',3)}
      {field('positioning','Recommended positioning',3)}
    </>}
    {section==='Versions' && [...versions].reverse().map(v=><details key={v.number}>
      <summary>Version {v.number} · {v.submittedAt?'Submitted':v.approvedAt?'Approved':'Draft'}</summary>
      <b>{v.company} · {v.title}</b>
      <p>Saved by {v.by} · {stamp(v.at)}</p>
      {v.approvedAt&&<p>Approved by {v.approvedBy} · {stamp(v.approvedAt)}</p>}
      {v.dispatch?.state==='confirmed'&&<p>Receipt confirmed · {new URL(v.dispatch.url).hostname} · {v.dispatch.email} · Résumé{v.dispatch.letter?' and letter':''}</p>}
      {v.submittedAt&&<p>Recorded by {v.submittedBy} · {stamp(v.submittedAt)}</p>}
      {v.submittedAt&&v.responses?.map((p,i)=><div key={i}><b>{p.question}</b><p className={s.pre}>{p.answer}</p></div>)}
      {v.submittedAt&&v.reportedResponses&&<div><b>Recorded answers · Shared with workspace</b><p className={s.pre}>{v.reportedResponses}</p></div>}
      {v.reqId&& <p>Requisition {v.reqId}</p>}
      <Posting url={v.url}/>
      <Trace trace={v.tailoring}/>
      {v.resume&&profile&&<FoundationImport profile={profile} version={v} disabled={busy||pending}/>}
      {Object.entries(materials).map(([k,label])=>v[k]&&<div key={k}><b>{label}</b><p className={s.pre}>{v[k]}</p></div>)}
    </details>)}
    {section==='External submission'&&canRecordExternal&&<>
      <h3>Record a completed external application</h3>
      {!mayRecord&&<p className={s.caution}>Check the prior attempt and record positive employer evidence before using this option.</p>}
      <p>{job.company||'Employer'} · {job.title||'Role'}</p>
      <Posting url={job.url}/>
      <p>This records an application already completed outside Ascend. It does not send anything or mark any existing draft as submitted.</p>
      <label>Application date<input type="date" value={date} max={today()} onChange={e=>{chooseDate(e.target.value);confirmSubmit(false)}}/></label>
      <label>Applied by<input value={externalAppliedBy} onChange={e=>{setExternalAppliedBy(e.target.value);setDirty(true);confirmSubmit(false)}} maxLength={200} placeholder="Your name or the person who applied"/></label>
      <label>Questions and answers actually submitted · optional<textarea rows={4} maxLength={30000} value={externalReported} onChange={e=>{setExternalReported(e.target.value);setDirty(true);confirmSubmit(false)}} placeholder="Enter only known submitted answers"/></label>
      <p>Paste the exact questions and answers so both members can see them in Submitted archive. Leave unknowns blank and omit sensitive identifiers.</p>
      <label className={s.confirm}><input type="checkbox" checked={confirmed} onChange={e=>confirmSubmit(e.target.checked)}/>I confirm the application was already submitted outside Ascend on this date.</label>
    </>}
    {section==='Apply'&&canSubmit&&<ApplyPanel reviewEndpoint={reviewEndpoint} practice={practice} supervisedStatus={supervisedStatus} oneReview={oneReview} reviewRole={reviewRole} beginReview={value=>{if(!dirty&&!busy&&flow.beginReview(value))move(steps[1])}} {...{recoverAttempt,readPosting,job,profile,data,busy,dirty,applyNow,checkForm,move,done,save,actor}}/>}
    {section==='Submission' && !reviewEndpoint && canSubmit && !lockedRun(original) && <>
      <h3>{job.company} · {job.title}</h3>
      <p>Version {last?.number} approved by {last?.approvedBy}. Complete your application on the employer’s site, then record it here.</p>
      <Posting url={job.url}/>
      <button className={s.link} style={{display:'flex',margin:'16px 0'}} onClick={()=>move('Materials')}>View approved materials <Icon name="arrow"/></button>
      <label>Application date<input type="date" value={date} max={today()} onChange={e=>chooseDate(e.target.value)}/></label>
      <label>Questions and answers you submitted · optional<textarea rows={4} maxLength={30000} placeholder="Paste a copy from the employer’s form" value={reported} onChange={e=>setReported(e.target.value)}/></label>
      <p>Paste the exact questions and answers for both members to see in Submitted archive. Omit sensitive identifiers.</p>
      <label className={s.confirm}><input type="checkbox" checked={confirmed} onChange={e=>confirmSubmit(e.target.checked)}/>I submitted this approved version externally.</label>
      <p>Recording locks the submitted version and date. This action sends nothing to the employer.</p>
    </>}
  </Dialog>
}
