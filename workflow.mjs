import {onHold,retainedManual} from './attempt-hold.mjs'
import { rank } from './ranking.mjs'

export const stages = ['Saved', 'Preparing', 'Approved', 'Applied', 'Interview', 'Offer', 'Closed']
const weights = { skills: 40, experience: 25, interest: 15, location: 10, compensation: 10 }
const fields = ['company','title','url','reqId','resume','coverLetter','answers']
const textFields = [...fields,'source','track','location','pay','description','strengths','gaps','positioning','nextAction','notes','followUp']
const newId = () => globalThis.crypto.randomUUID()
const clean = a => String(a ?? '').trim()
const key = a => clean(a).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const employer = a => key(a).replace(/\s+(inc|corp|corporation|llc|ltd|incorporated|limited)$/,'')
const titleKey = a => key(a).replace(/\bsr\b/g,'senior').replace(/\bjr\b/g,'junior')
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s
const eastern = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'})
export function today(date = new Date()) {
  const parts = Object.fromEntries(eastern.formatToParts(date).map(p => [p.type,p.value]))
  return [parts.year,parts.month,parts.day].join('-')
}
export function weekCount(jobs, now = today()) {
  const date = new Date(now)
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay()+6)%7)
  const monday = date.toISOString().slice(0,10)
  return jobs.filter(job=>isSubmitted(job) && job.appliedOn >= monday && job.appliedOn <= now && validDate(job.appliedOn)).length
}
export function blankJob() {
  return {...Object.fromEntries(textFields.map(k=>[k,''])),id:'',status:'Saved',source:'Direct',appliedOn:'',
    ratings:Object.fromEntries(Object.keys(weights).map(k=>[k,50])),unrated:true,versions:[]}
}
export function workspace(raw) {
  if (raw != null && (!Array.isArray(raw.jobs) || raw.jobs.some(j=>!j?.id) ||
    new Set(raw.jobs.map(j=>j.id)).size !== raw.jobs.length)) throw Error('Could not verify existing roles. Refresh before editing.')
  return {jobs:[], ...raw, weights:{...weights,...raw?.weights}, goal:{min:35,max:50,...raw?.goal}}
}
export function validateSave(current, next) {
  const {min,max} = next.goal
  if (!Number.isInteger(min)||!Number.isInteger(max)||min<1||max<min) throw Error('Enter a positive weekly target range.')
  rank(blankJob().ratings,next.weights)
  workspace(next)
  const ids = new Set(next.jobs.map(j=>j.id))
  if (current.jobs.some(j=>!ids.has(j.id))) throw Error('A role was missing from the update. Refresh before saving.')
}
export function isSubmitted(job) {
  return Boolean(job.submittedAt || job.appliedOn || ['Applied','Offer','Interview'].includes(job.status))
}
export function scoreJob(job, prefs = weights) {
  if (job.ratings && !job.unrated) {
    try { return { ...rank(job.ratings,prefs),kind:'Fit' } }
    catch { /* Incomplete historical rating. Do not assign an artificial 50. */ }
  }
  return Number.isFinite(job.sourceScore)
    ? {score:job.sourceScore,kind:'Source',contributions:{}}
    : {score:null,kind:'Unrated',contributions:{}}
}
export function safeUrl(input) {
  const v=clean(input)
  if (!/^https?:\/\//i.test(v) || /[\u0000-\u0020\\]/.test(v)) return ''
  try {
    const u=new URL(v)
    if (u.username || u.password || !u.hostname) return ''
    return u.href
  } catch { return '' }
}
function posting(url) {
  if (!safeUrl(url)) return ''
  const u = new URL(url)
  for (const k of [...u.searchParams.keys()]) {
    if (/^(utm_|source$|ref$|gh_src$|trackingId$|trk$|jobSite$)/i.test(k)) u.searchParams.delete(k)
  }
  u.searchParams.sort()
  // Hash routes can identify different openings on the same careers page.
  return u.host.replace(/^www\./,'')+u.pathname.replace(/\/+$/,'')+u.search+(/^#(\/|!)/.test(u.hash)?u.hash:'')
}
function identity(job) {
  const co=employer(job.company), title=titleKey(job.title), req=clean(job.reqId).toLowerCase()
  const link=posting(job.url)
  const external=clean(job.externalId)
  const hard=[link && 'link:'+link, req && co && 'req:'+co+'|'+req,external && 'ext:'+(external.startsWith('ASC-OPP-')?'ascend':key(job.source))+'|'+external].filter(Boolean)
  // Prior addresses identify an attempt even after its listing changes.
  // They never select a new delivery target.
  for (const version of [job,...(Array.isArray(job.versions)?job.versions:[])]) {
    const dispatch=version?.dispatch
    if (!dispatch?.url) continue
    for (const value of [dispatch.url,version.url]) {
      const address=posting(value)
      if (address) hard.push('link:'+address)
    }
  }
  const pair=co+'|'+title
  if (!hard.length && job.importFingerprint) hard.push('file:'+job.importFingerprint)
  return {hard,pair}
}
function indexJobs(existing) {
  const exact=new Map(), pairs=new Map()
  function add(job) {
    const {hard,pair}=identity(job)
    for (const id of hard) exact.set(id,job)
    if(!pairs.has(pair))pairs.set(pair,[])
    pairs.get(pair).push(job)
  }
  function match(job) {
    const {hard,pair}=identity(job)
    for (const id of hard) {
      if (exact.has(id)) return {kind:'duplicate',reason:'Already listed · '+exact.get(id).company+' · '+exact.get(id).title}
    }
    // A changed or missing URL alone does not identify a separate opening.
    const other=pairs.get(pair)?.find(prev=>!safeUrl(job.url)||!safeUrl(prev.url)||
      !clean(job.reqId)||!clean(prev.reqId)||clean(job.reqId).toLowerCase()===clean(prev.reqId).toLowerCase())
    if (other) return {kind:'possible',reason:'Same employer and title · '+other.status+' '+(other.appliedOn||'')}
    if (job.historyDuplicate) return {kind:'duplicate',reason:'Same requisition in the application archive'}
    if (job.priorFlag) return {kind:'possible',reason:job.priorFlag}
    return {kind:'new',reason:''}
  }
  existing.forEach(add)
  return {add,match}
}
export function matchJob(job, existingJobs) {
  return indexJobs(existingJobs.filter(j=>!job.id || j.id!==job.id)).match(job)
}
function material(job) {
  return Object.fromEntries(fields.map(k=>[k,job[k]??'']))
}
function sameVersion(a,b) {
  return Boolean(a && b && fields.every(k=>(a[k]??'')===(b[k]??'')))
}
function validateJob(j) {
  if (!clean(j.company) || !clean(j.title)) throw Error('Enter a company and a job title.')
  if (j.url && !safeUrl(j.url)) throw Error('Use a complete http or https posting link without credentials.')
  if (j.followUp && !validDate(j.followUp)) throw Error('Choose a valid follow-up date.')
  for (const k of textFields) {
    const v=j[k]||''
    if (typeof v!=='string'||v.includes('\0')||v.length>100000) throw Error('Check '+k+' for invalid text or excessive length.')
  }
}
export function saveJob(data,draft,actor,action='save',reportedResponses='',externalAppliedBy='') {
  if (!actor || !['save','approve','submit','recordExternal'].includes(action)) throw Error('Sign in again before making this change.')
  const old=draft.id && data.jobs.find(j=>j.id===draft.id)
  if (draft.id && !old) throw Error('Refresh and reopen this opportunity.')
  if(onHold(old))throw Error('Check the application result on the Apply tab before editing or recording a submission.')
  const job={...old,...draft,id:old?.id || newId(),versions:[...(old?.versions||[])]}
  // Only the saved record can supply the active run and earlier versions.
  if(old?.attemptIds)job.attemptIds=[...old.attemptIds]
  else delete job.attemptIds
  if (old?.dispatch) job.dispatch=old.dispatch
  else delete job.dispatch
  for (const k of ['company','title','reqId','url']) job[k]=clean(job[k])
  validateJob(job)
  if (action==='recordExternal'||!old || ['company','title','url','reqId'].some(k=>clean(old[k])!==job[k])) {
    if (matchJob(job,data.jobs).kind==='duplicate') throw Error('That posting is already in your pipeline.')
  }
  // Submission provenance is set by the explicit record action, not draft/import fields.
  delete job.externalSubmission
  const at=new Date().toISOString()
  const last=job.versions[job.versions.length-1]
  const hasContent=[job.resume,job.coverLetter,job.answers].some(s=>clean(s))
  const changed=!sameVersion(last,job)
  if (old && isSubmitted(old)) {
    if (action!=='save'||!['Applied','Interview','Offer','Closed'].includes(job.status)) throw Error('This application was already submitted.')
    if (old.submittedAt && (!sameVersion(old.externalSubmission?old:last,job) || old.appliedOn!==job.appliedOn)) throw Error('Submitted materials and date are locked.')
    job.submittedAt=old.submittedAt
    job.submittedBy=old.submittedBy
    if(old.externalSubmission)job.externalSubmission=old.externalSubmission
    if (job.appliedOn && (!validDate(job.appliedOn)||job.appliedOn>today())) throw Error('Choose a valid application date through today.')
    if (old.appliedOn && !job.appliedOn) throw Error('Keep the original application date.')
  } else if (action==='recordExternal') {
    // Do not certify an existing draft or approval as the one sent.
    if (old?.dispatch?.state==='confirmed') throw Error('Check the already confirmed application before recording another submission.')
    if (old ? !sameVersion(old,job) : hasContent) throw Error('Save role or draft changes before recording an external submission.')
    if (!validDate(job.appliedOn) || job.appliedOn>today()) throw Error('Choose the actual application date through today.')
    if(typeof externalAppliedBy!=='string'||!externalAppliedBy.trim()||externalAppliedBy.length>200||/[\u0000-\u001f]/.test(externalAppliedBy))
      throw Error('Enter who actually submitted the application.')
    if(typeof reportedResponses!=='string'||reportedResponses.length>30000||reportedResponses.includes('\0'))throw Error('Check the length and content of the submitted answers.')
    if(job.dispatch)job.dispatch={...job.dispatch,state:'recorded'}
    job.externalSubmission={appliedBy:externalAppliedBy.trim(),recordedBy:actor,recordedAt:at,
      ...(reportedResponses.trim()?{reportedResponses}:{})}
    job.submittedAt=at
    job.submittedBy=actor
    job.status='Applied'
  } else if (action==='submit') {
    if (old?.status!=='Approved'||!last?.approvedBy||last.submittedAt||changed) throw Error('Review and approve the current version before recording a submission.')
    if (!validDate(job.appliedOn) || job.appliedOn>today()) throw Error('Choose the actual application date through today.')
    if(job.dispatch)job.dispatch={...job.dispatch,state:'recorded'}
    job.submittedAt=at
    job.submittedBy=actor
    job.status='Applied'
    if(typeof reportedResponses!=='string'||reportedResponses.length>30000||reportedResponses.includes('\0'))throw Error('Check the length and content of the submitted answers.')
    job.versions[job.versions.length-1]={...last,submittedAt:at,submittedBy:actor,appliedOn:job.appliedOn,
      ...(reportedResponses.trim()?{reportedResponses}:{})}
  } else {
    if (!['Saved','Preparing','Closed','Approved'].includes(job.status)) throw Error('Approve your materials before recording a submission.')
    job.appliedOn=''
    delete job.submittedAt
    delete job.submittedBy
    if(changed&&job.dispatch&&!retainedManual(old)){
      if(['manual','undelivered','paused'].includes(job.dispatch.state)){
        const i=job.versions.findIndex(v=>v.number===job.dispatch.version)
        if(i<0||!job.dispatch.id||(job.versions[i].dispatch&&job.versions[i].dispatch.id!==job.dispatch.id))
          throw Error('Check the previous manual attempt before editing.')
        job.versions[i]={...job.versions[i],dispatch:{...job.dispatch}}
      }
      delete job.dispatch
    }
    const fresh = () => ({...material(job),...(job.tailoring?{tailoring:job.tailoring}:{}),number:job.versions.length+1,at,by:actor})
    if (changed && (hasContent||last)) job.versions.push(fresh())
    if (action==='approve') {
      if (!hasContent) throw Error('Add a résumé, cover letter or application answers to review.')
      if (old?.status==='Approved' && !changed) throw Error('This version is already approved.')
      if (!changed && last?.approvedBy) job.versions.push(fresh())
      const i=job.versions.length-1
      job.versions[i]={...job.versions[i],approvedAt:at,approvedBy:actor}
      job.status='Approved'
    } else if (job.status==='Approved' && (changed || old?.status!=='Approved')) {
      job.status='Preparing'
    } else if (job.status==='Saved' && hasContent && changed) job.status='Preparing'
  }
  job.updatedAt=at
  job.updatedBy=actor
  if (!old) job.createdAt=at
  return {...data,jobs:old ? data.jobs.map(j=>j.id===job.id?job:j) : [job,...data.jobs]}
}

// Accept regular CSV (including quoted multiline job descriptions) and TSV.
export function readTable(text) {
  const sep=text.split(/\r?\n/,1)[0].includes('\t')?'\t':','
  const lines=[]
  let row=[],field='',quoted=false
  for (let i=0;i<=text.length;i++) {
    const ch=text[i]
    if (quoted) {
      if (ch==='"' && text[i+1]==='"') {field+='"'; i++}
      else if (ch==='"') quoted=false
      else if (ch===undefined) throw Error('A quoted field is missing its closing quote.')
      else field+=ch
    } else if (ch==='"'&&!field) quoted=true
    else if (ch===sep) {row.push(field);field=''}
    else if (ch==='\n' || ch==='\r'||ch===undefined) {
      row.push(field)
      if (row.some(s=>s.trim())) lines.push(row)
      if (ch==='\r' && text[i+1]==='\n') i++
      row=[];field=''
    } else field+=ch
  }
  const [header,...records]=lines
  if (!header || new Set(header.map(key)).size!==header.length) throw Error('Choose a file with unique column headings.')
  return records.map(cols=>cols.length===header.length ? Object.fromEntries(header.map((h,i)=>[h,cols[i]])) : null)
}
const norm = s=>key(s).replace(/ /g,'')
function display(value) {
  if (Array.isArray(value)) return value.map(display).filter(Boolean).join('\n')
  if (value && typeof value==='object') return Object.entries(value).filter(([,v])=>v!=null).map(([k,v])=>k.replace(/_/g,' ')+' — '+display(v)).join('\n')
  return clean(value)
}
function readRole(row) {
  if (!row||typeof row!=='object'||Array.isArray(row)) throw Error('Missing fields or unequal columns.')
  const values=new Map(Object.entries(row).map(([k,v])=>{
    if (typeof v==='string' && v.startsWith('[') && v.endsWith(']')) {
      try { v=JSON.parse(v) } catch { /* plain bracketed text */ }
    }
    return [norm(k),v]
  }))
  const field=(...names)=>names.map(n=>display(values.get(norm(n)))).find(v=>v && !/^(n\/a|null|none|unknown|undisclosed|not specified)$/i.test(v))||''
  const job=blankJob()
  // Import only explicit draft text. A file cannot supply approvals, actors,
  // application dates or version history. Ordinary sourcing rows are unchanged.
  if (Object.hasOwn(row,'application_draft')) {
    const draft=row.application_draft
    if (!draft || typeof draft!=='object' || Array.isArray(draft)) throw Error('Expected a draft with text fields.')
    for (const [input,target] of [['resume','resume'],['cover_letter','coverLetter'],['answers','answers']]) {
      if (!Object.hasOwn(draft,input)) continue
      if (typeof draft[input]!=='string') throw Error('Use plain text for draft materials.')
      job[target]=draft[input].trim()
    }
    if (!job.resume && !job.coverLetter && !job.answers) throw Error('No draft text found. Check the file before importing.')
  }
  job.company=field('company','employer','company_name','employer_name','organization')
  job.title=field('title','job_title','role','position','role_title')
  job.externalId=field('opportunity_id','external_id','id','record_id')
  job.reqId=field('requisition_id','req_id','requisition','job_id','posting_id','job_number')
  job.source=field('source_name','source','discovery_source','platform','job_board')||'Sourcing'
  job.url=field('official_application_url','official_apply_url','application_url','apply_url','posting_url','job_url','job_description_url','url','link','official_url','application_link','source_url','posting')
  const track=field('track','search_track','lane')
  job.track=/^(track[\s_-]*)?a\b|immediate|short.term|income/i.test(track)?'A':/^(track[\s_-]*)?b\b|long.term|career/i.test(track)?'B':''
  job.location=field('location','location_text','job_location','location_and_work_mode')
  const mode=field('work_mode','work_model','work_arrangement','remote_policy','remote_hybrid_onsite')
  if(mode && !job.location.toLowerCase().includes(mode.toLowerCase())) job.location=[job.location,mode].filter(Boolean).join(' · ')
  const comp = typeof row.compensation==='object' && row.compensation || {}
  job.pay=field('compensation_text','pay','salary','pay_range','salary_range','compensation_range') || (typeof row.compensation==='string'?field('compensation'):'')
  if (!job.pay) {
    const currency = comp.currency || field('compensation_currency') || 'USD'
    const format = v => !isFinite(+v) ? v : (currency==='USD'?'$':currency+' ')+Number(v).toLocaleString('en-US')
    const range=[comp.low??field('salary_min','pay_min','compensation_min','compensation_low'),comp.high??field('salary_max','pay_max','compensation_max','compensation_high')].filter(Boolean).map(format)
    if (range.length) job.pay=[[...new Set(range)].join('–'),comp.period||field('pay_unit','salary_unit','compensation_unit','compensation_period')].filter(Boolean).join(' / ')
  }
  const full=field('full_job_description','full_available_job_description','full_description')
  const general=field('description','job_description','jd_text','jd','description_text')
  const brief=field('job_description_summary','job_summary','jd_summary','summary')
  const status=field('description_capture_status','description_kind')
  const jd=full||general||brief
  const required=field('required_qualifications','requirements','required')
  const preferred=field('preferred_qualifications','preferred')
  const summary=/^source summary\b/i.test(jd)||(!full&&(/summary|paraphras|partial/i.test(status)||(!general&&!!brief)))
  const confirmed=!summary&&!!jd&&(!!full||/^full(?:$|_| )/i.test(status))
  const notes=[required&&'Required\n'+required,preferred&&'Preferred\n'+preferred].filter(Boolean)
  job.description=[summary&&jd&&!/^source summary\b/i.test(jd)?'Source summary\n'+jd:jd,...notes.filter(x=>!jd.includes(x.slice(x.indexOf('\n')+1)))].filter(Boolean).join('\n\n')
  if(confirmed){
    job.descriptionKind='full'
    job.postingInfo={kind:'import'}
    if(brief&&brief!==jd)job.sourceSummary=brief
    else if(general&&general!==full&&full)job.sourceSummary=general
  }else if(summary)job.descriptionKind='summary'
  job.strengths=field('strengths','relevant_experience','matching_experience','match_rationale','why_fit','experience_match','fit_evidence','fit')
  job.gaps=[field('gaps','missing_qualifications_or_evidence','missing_qualifications','skill_gaps','missing'),field('red_flags','potential_red_flags','risks','concerns')].filter(Boolean).join('\n')
  job.positioning=[field('positioning','recommended_resume_positioning','resume_positioning','resume_angle'),field('recommended_portfolio_projects','portfolio_projects','projects')].filter(Boolean).join('\n')
  job.nextAction=field('recommended_next_action','next_action','action','recommendation')
  const prior=field('prior_application_status','prior_application','duplicate_status','history_check','prior_application_check')
  if (prior && !(prior==='prior_employer_application_other_requisition' && job.reqId) && !/^(none\b|no(?:\b|_)|new\b|clear\b|not found|not applied)/i.test(prior)) job.priorFlag=prior.replace(/_/g,' ')
  job.priority=field('priority','priority_tier')
  job.batchOrder=Number(field('first_batch_order'))||null
  job.effortMinutes=Number(field('estimated_application_effort_minutes','effort_minutes'))||null
  job.discoveredOn=field('date_discovered','discovered_on')
  job.verifiedOn=field('date_last_verified','verified_on')
  job.queueState=field('queue_state')
  job.verification=field('verification_status')
  if (/older_cached|not_rendered/.test(job.verification)) {
    job.nextAction='Recheck posting first' + (job.nextAction ? ' · '+job.nextAction : '')
  }
  job.historyDuplicate=prior==='same_requisition_history_hit'
  if (job.queueState==='hold_or_selective') job.priorFlag='Hold for review · '+(job.priorFlag||job.nextAction||'Check eligibility')
  if (job.queueState==='history_hold') job.priorFlag='Check application history · '+(job.priorFlag||'Potential overlap')
  const score=field('overall_score','total_score','score','score_total','score_100','fit_score','priority_score','score_out_of_100').replace(/(\/100|%)$/,'')
  if (score!==''&&Number.isFinite(Number(score))&&Number(score)>=0&&Number(score)<=100) job.sourceScore=Number(score)
  const context=[
    ['Employment',field('employment_type','contract_type','job_type').replace(/_/g,' ')],
    ['Pay basis',comp.basis||field('compensation_basis')],
    ['Hours',comp.published_hours_per_week||comp.published_total_hours||field('compensation_published_hours_per_week','compensation_published_total_hours')],
    ['Eligibility',field('florida_eligibility').replace(/_/g,' ')],
    ['Posted',field('date_posted','posted_date','posted_on')],
    ['Last checked',field('last_verified','date_last_verified','verified_on','last_verified_date','verification_date')],
    ['Source check',field('verification_status','verification_notes','posting_status').replace(/_/g,' ')],
    ['Priority',field('priority','priority_tier')],
    ['Estimated minutes',field('estimated_effort_minutes','estimated_application_effort_minutes','effort_minutes')],
    ['Networking',field('networking_opportunities','networking','referral_path','networking_angle')],
    ['Prior application',prior.replace(/_/g,' ')],
    ['Score breakdown',field('scoring_components','score_components','component_scores','score_breakdown') ||
      Object.keys(row).filter(k=>k.startsWith('score_')).map(k=>k.slice(6).replace(/_/g,' ')+' — '+row[k]).join('\n')]
  ]
  job.notes=[field('notes'),...context.filter(([,v])=>v).map(([k,v])=>k+' — '+v)].filter(Boolean).join('\n')
  job.importFingerprint=[employer(job.company),titleKey(job.title),key(job.location),key(job.source)].join('|')
  validateJob(job)
  return job
}
export function previewImport(text,existingJobs) {
  if (typeof text!=='string'||text.length>5_000_000) throw Error('Select a JSON or CSV file under 5 MB.')
  const raw=text.trim()
  let records
  if (/^[\[{]/.test(raw)) {
    let doc
    try {doc=JSON.parse(raw)} catch {throw Error('Could not parse JSON. Check the file format.')}
    records=Array.isArray(doc)?doc:doc?.opportunities??doc?.jobs??doc?.records??doc?.results??doc?.data??doc?.pipeline??[doc]
  } else records=readTable(raw)
  if (!Array.isArray(records)||!records.length) throw Error('No opportunities found. Include at least a company and title.')
  if (records.length>500) throw Error('Please split your file into batches of up to 500 roles.')
  const index=indexJobs(existingJobs)
  return records.map((row,i)=>{
    try {
      const job=readRole(row)
      const result=index.match(job)
      if (result.kind!=='duplicate') index.add(job)
      return {job,...result}
    } catch(e) {
      return {job:{...blankJob(),title:'Record '+(i+1)},kind:'invalid',reason:e instanceof RangeError?'Check the record format.':e.message}
    }
  })
}
export function importSelected(data,selectedJobs,actor) {
  if (!actor || !selectedJobs.length) throw Error('Choose at least one role to import.')
  const index=indexJobs(data.jobs)
  const at=new Date().toISOString()
  const additions=selectedJobs.map(job=>{
    validateJob(job)
    if (index.match(job).kind==='duplicate') throw Error('Already listed. Review the import again.')
    index.add(job)
    const draft=[job.resume,job.coverLetter,job.answers].some(value=>clean(value))
    const versions=draft ? [{...material(job),number:1,at,by:actor}] : []
    return {...job,id:newId(),createdAt:at,updatedAt:at,updatedBy:actor,status:draft?'Preparing':'Saved',appliedOn:'',versions}
  })
  return {...data,jobs:[...additions,...data.jobs]}
}
