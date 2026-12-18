// One private, revision-checked record per archived attempt. No server-side portal
// access, scheduling, receipt reconciliation, stage changes or submission writes.
import {applyObservation,createState,defineEmployerConfig,roleKeyOf} from './workday-tracking.mjs'
import {listingSite,listedPortal} from './sites.mjs'
import {mailbox,portal,readRows,requireCheck,safeLabel,taskRow,validReq,visibleAccount} from './reader/parse.mjs'

const prefix = 'v:workday1:'
const fold = text => text.trim().toLowerCase()
const sameSite = (a,b) => a.host===b.host && a.site===b.site
const iso = v => typeof v==='string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString()===v
const wrongSite = 'This link does not match the employer and careers site for this application.'
const review = 'This private check needs review. Refresh and verify the original application before continuing.'
const single = 'Check the active and inactive lists and try the original confirmation link. No unique requisition match was found.'
const cleanName = s => fold(s).replace(/[^a-z0-9]/g,'')
// The branded posting and Candidate Home use different domains. Pin both
// and keep the posting's requisition separate from the Workday application ID.
const cignaHome='https://cigna.wd5.myworkdayjobs.com/cignacareers/userHome'
function cignaRequisition(row) {
  if (fold(row.company)!=='the cigna group') return ''
  return /^https:\/\/jobs\.thecignagroup\.com\/us\/en\/job\/CIGNUS(\d{8})EXTERNALENUS\/[a-z0-9-]+\/?$/i.exec(row.url)?.[1] || ''
}
function confirmation(link) {
  // Login links are transient. Accept only an exact listed route and a single
  // application ID, never a redirect or a destination supplied by another site.
  if (typeof link==='string' && /\/login\?Job_Application_ID=[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(link)) {
    const dest=portal(link.replace('/login?', '/userHome?'))
    requireCheck(listedPortal(dest) && link===dest.home.replace(/userHome$/, 'login')+new URL(link).search,wrongSite)
    return dest
  }
  return portal(link)
}
function requiresReference(row) {
  const entry=listingSite(row)
  return Boolean(cignaRequisition(row) || (entry && !entry.general))
}
function posting(row) {
  if (cignaRequisition(row)) return portal(cignaHome)
  const entry=listingSite(row)
  if (entry) return portal('https://'+entry.site+'/userHome')
  if (!row.url || !/myworkday(?:jobs|site)\.com/i.test(row.url)) return null
  return portal(row.url,true)
}
function verifyEmployer(row,site) {
  const known=posting(row)
  // With no archived Workday URL, only an exact employer slug plus the
  // applicant's explicit confirmation can establish a new portal.
  requireCheck(known ? sameSite(known,site) : site.host.endsWith('.myworkdayjobs.com') && cleanName(row.company)===cleanName(site.host.split('.')[0]),wrongSite)
}
export function verifiedLink(home,link,applicationRef=null) {
  requireCheck(sameSite(portal(home),confirmation(link)),wrongSite)
  const ref=new URL(link).searchParams.get('Job_Application_ID')
  requireCheck(!applicationRef || ref===applicationRef,'Use the original application link or open the general Candidate Home page.')
  return link
}
function checkedTasks(items) {
  requireCheck(Array.isArray(items) && items.length<=30,review)
  return items.map(item=>{
    requireCheck(typeof item?.due==='string',review)
    return taskRow(item.title,item.due)
  })
}
function loadRecord(data,hub,row,expected) {
  requireCheck(data?.version===1 && data.owner===hub.owner && data.company===row.company &&
    data.title===row.title && data.applied===row.applied && (data.applicationRef===null || validReq(data.applicationRef)) && mailbox(data.email) && validReq(data.requisition) &&
    (!expected.email || data.email===expected.email) && (!expected.requisition || data.requisition===expected.requisition),review)
  if (requiresReference(row)) requireCheck(data.applicationRef && data.applicationRef!==data.requisition,review)
  const site=portal('https://'+data.host+'/'+data.locale+data.site+'/userHome')
  requireCheck(sameSite(data,site) && data.locale===site.locale,review)
  verifyEmployer(row,site)
  requireCheck(typeof data.needsRefresh==='boolean' && typeof data.tasksVerified==='boolean' &&
    Array.isArray(data.history) && data.history.length<=100 &&
    (data.status ? safeLabel(data.status) && iso(data.checkedAt) : data.status==='' && data.checkedAt===''),review)
  const history=data.history.map(({status,at})=>{
    requireCheck(safeLabel(status)&&iso(at),review)
    return {status,at}
  })
  requireCheck((history.at(-1)?.status??'')===data.status,review)
  return {home:site.home,applicationRef:data.applicationRef,email:data.email,requisition:data.requisition,status:data.status,checkedAt:data.checkedAt,
    needsRefresh:data.needsRefresh,tasksVerified:data.tasksVerified,tasks:checkedTasks(data.tasks),history}
}

export function manualModel(hub,row) {
  if (!hub.manualWorkday || !hub.ready || !hub.owner || hub.owner==='preview' || !row?.applied ||
      !row.company || !row.title || row.linkConflict || hub.byRole.get(row.key)?.note?.duplicate) return null
  const original=hub.byRole.get(row.key)
  if (!original || original.job!==row.job) return null
  const history=original.history || (!row.job && original)
  // Never treat an application ID from a history export as a requisition.
  const submitted=row.job?.versions?.find(v=>v.submittedAt)
  if (['running','uncertain'].includes(row.job?.dispatch?.state) ||
      !(row.receipt?.state==='confirmed' || row.job?.submittedAt ||
      (history && /^(submitted|applied|application received|application · submitted|submitted; acknowledgment located|in review|under review|interview|offer|not selected|rejected)$/i.test(history.portal)))) return null
  const keys=[row.key,row.historyKey].filter(Boolean).map(k=>prefix+k)
  const saved=keys.filter(k=>hub.indexed.has(k))
  const key=saved[0]||keys[0]
  if (key.length>420 || /[@/?#]/.test(key)) return null
  try {
    const email=fold(row.receipt?.email||'')
    const listed=listingSite(row)
    const branded=cignaRequisition(row)||listed?.requisition
    const requisition=String(submitted?.reqId||row.job?.reqId||branded||(listed && history?.reqId)||'').trim()
    if (listed && history?.reqId) requireCheck(String(history.reqId)===requisition,review)
    if (branded) requireCheck(requisition===branded && (!history?.reqId || String(history.reqId)===branded),review)
    const site=posting(row)
    if (!site && !saved.length && row.url && !/workday/i.test(row.source+' '+row.url)) return null
    requireCheck(saved.length<=1 && (!email||mailbox(email)) && (!requisition||validReq(requisition)),review)
    const record=saved.length ? loadRecord(hub.get(key),hub,row,{email,requisition}) : null
    return {key,email,requisition,home:record?.home||(requiresReference(row)?'':site?.home||''),record,error:''}
  } catch {
    return {key,error:review,record:null,home:'',email:'',requisition:''}
  }
}
function modelFor(hub,row,connected) {
  const model=manualModel(hub,row)
  requireCheck(model && !model.error && Boolean(model.record)===connected,review)
  return model
}
function write(hub,row,key,record) {
  const {host,site,locale}=portal(record.home)
  const {email,requisition,applicationRef,checkedAt,status,tasks,tasksVerified,history,needsRefresh}=record
  const data={version:1,owner:hub.owner,company:row.company,title:row.title,applied:row.applied,host,site,locale,
    email,requisition,applicationRef,checkedAt,status,tasks,tasksVerified,history,needsRefresh}
  requireCheck(!/https?:\/\/|[?&](token|sig|code)=/i.test(JSON.stringify(data)),review)
  return {key,rev:hub.indexed.get(key)?.rev||0,data}
}

export function connectManual(hub,row,{link,email,requisition,confirmed}) {
  const model=modelFor(hub,row,false)
  requireCheck(confirmed===true,'Confirm the original submission details.')
  const site=confirmation(link)
  verifyEmployer(row,site)
  email=fold(email)
  requisition=requisition.trim()
  requireCheck(mailbox(email) && (!model.email || email===model.email),'Check the original application email.')
  requireCheck(validReq(requisition) && (!model.requisition || model.requisition===requisition) &&
    new URL(link).searchParams.get('Job_Application_ID')!==requisition,'Use the exact job requisition, separate from the application ID.')
  const applicationRef=new URL(link).searchParams.get('Job_Application_ID')
  requireCheck(!requiresReference(row) || applicationRef,'Use the original confirmation link with its application ID.')
  for (const [key,other] of hub.indexed) {
    if (!key.startsWith(prefix) || key===model.key) continue
    const prior=other?.data
    if (prior?.owner!==hub.owner || prior.email!==email || !sameSite(prior,site)) continue
    if (!applicationRef || !prior.applicationRef)
      requireCheck(prior.requisition!==requisition,'This requisition is already connected for this account. Review the original submission.')
    requireCheck(!applicationRef || applicationRef!==prior.applicationRef,
      'This application link is already connected to another record. Review the original submission.')
  }
  const record={email,requisition,applicationRef,home:site.home,checkedAt:'',status:'',tasks:[],tasksVerified:false,history:[],needsRefresh:false}
  return {url:link,change:write(hub,row,model.key,record)}
}

function readCheck(raw,row,record,now) {
  requireCheck(typeof raw==='string',review)
  const text=raw.trim()
  requireCheck(text && text.length<=100000,'Copy a single Candidate Home view.')
  if (text.startsWith('{')) {
    let packet
    try { packet=JSON.parse(text) } catch { throw Error('Copy the complete reader result.') }
    requireCheck(packet?.format==='ascend-workday-1' && packet.requisition===record.requisition &&
      packet.email===record.email && sameSite(portal(record.home),packet), 'Check the reader’s account, employer and requisition.')
    requireCheck(iso(packet.at) && packet.at<=now && Date.parse(now)-Date.parse(packet.at)<15*60000 &&
      (!record.checkedAt || packet.at>record.checkedAt),'Read Candidate Home again. This copy is stale or already saved.')
    requireCheck(Array.isArray(packet.statuses) && packet.statuses.every(safeLabel) &&
      typeof packet.tasksVerified==='boolean', review)
    const tasks=checkedTasks(packet.tasks)
    requireCheck(new Set(tasks.map(t=>fold(t.title))).size===tasks.length,review)
    requireCheck(packet.tasksVerified || !tasks.length,review)
    return {statuses:packet.statuses,tasks,tasksVerified:packet.tasksVerified,at:packet.at}
  }
  const lines=text.split(/\r?\n/).map(fold)
  const portalName=listingSite(row)?.portalName
  const employer=lines.includes(fold(row.company)) || (portalName && lines.includes(fold(portalName))) ||
    (cignaRequisition(row) && lines.includes('the cigna group careers'))
  requireCheck(employer && lines.some(l=>/^my applications(?: \(\d+\))?$/.test(l)),
    'Include the employer name on its own line and the My Applications heading.')
  requireCheck(lines.includes(record.email) && visibleAccount(text)===record.email,'Sign in with the original application email and copy the matching account.')
  requireCheck(!/https?:\/\/|(?:password|verification code|sign in to|loading…|loading\.\.\.)/i.test(text),
    'Wait for the dashboard to load and omit links or credentials.')
  // A trailing tab represents the empty Action cell in a copied Workday row.
  return {...readRows(raw,record.requisition),at:now}
}

export function refreshManual(hub,row) {
  const {key,record}=modelFor(hub,row,true)
  return write(hub,row,key,{...record,needsRefresh:true,tasksVerified:false})
}

// Project only this confirmed attempt into the reducer. A single-role manual
// check is never a complete account snapshot and must not mark siblings missing.
export function checkManual(hub,row,{text,confirmed},now=new Date().toISOString()) {
  const {key,record}=modelFor(hub,row,true)
  requireCheck(confirmed===true && iso(now) && (!record.checkedAt || now>record.checkedAt),
    'Confirm the current account, lists and tasks before reviewing.')
  const {statuses,tasks,tasksVerified,at}=readCheck(text,row,record,now)
  const {host,site}=portal(record.home)
  const employerId=host+'/'+site, memberId=hub.owner
  const {email,requisition:requisitionId}=record
  const configs={[employerId]:defineEmployerConfig({employerId,portalOrigin:'https://'+host,sitePath:'/'+site})}
  const step=(state,obs)=>applyObservation(state,{memberId,employerId,observedAt:at,...obs},{configs}).state
  const s=step(createState(),{kind:'receipt',applicationEmail:email,requisitionId,confirmed:true})
  const dashboard=step(s,{kind:'dashboard',email,loaded:true,attempt:'after_refresh',
    lists:{active:statuses.map(status=>({requisitionId,status}))}})
  const role=dashboard.roles[roleKeyOf(memberId,employerId,requisitionId)]
  if (statuses.length!==1 || role.tracking!=='connected') {
    return {preview:{...record,needsRefresh:true,tasksVerified:false},change:refreshManual(hub,row),message:single}
  }
  // Preserve the employer's exact label without mapping it to a hiring stage.
  const status=statuses[0]
  const history=status===record.status ? record.history : [...record.history,{status,at}]
  requireCheck(history.length<=100,'History is full. Keep the existing record and review the application in Workday.')
  const preview={...record,checkedAt:at,status,history,needsRefresh:false,tasksVerified,tasks:tasksVerified?tasks:record.tasks}
  return {preview,change:write(hub,row,key,preview),message:tasksVerified?'':'Task list unverified. Prior tasks will be retained.'}
}
