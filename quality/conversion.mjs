// Offline #105/#30. No I/O. One adjudicated snapshot per preassigned opening.
import {isDeepStrictEqual as equal} from 'node:util'
const day=86400000
function need(x){if(!x)throw new TypeError('Invalid or conflicting matched cohort')}
function stamp(s){
 need(typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s))
 const t=Date.parse(s)
 need(Number.isFinite(t)&&new Date(t).toISOString()===s)
 return t
}
const ratio=(n,d)=>d>0?n/d:null
function empty(){
 return {assigned:0,skipped:0,unconfirmed:0,uncertain:0,confirmed:0,overrides:0,
  completeWindow:0,stillFollowing:0,unknownCoverage:0,invitesWithoutCoverage:0,firstInvites:0,lateFirst:0,
  earlyInvites:0,repeatedInvites:0,prepReviewMinutes:0,missingTime:0}
}
function finish(a){
 const n=a.completeWindow,k=a.firstInvites,z=1.959963984540054
 const p=ratio(k,n)
 let interval95=null
 if(n){
  const m=(p+z*z/(2*n))/(1+z*z/n)
  const h=z*Math.sqrt((p*(1-p)+z*z/(4*n))/n)/(1+z*z/n)
  interval95=[k===0?0:100*(m-h),k===n?100:100*(m+h)]
 }
 return {...a,invitesPer100Complete:n?100*p:null,interval95,
   observedInvitesPerAssigned:ratio(k,a.assigned),
   minutesPerAssigned:a.missingTime?null:ratio(a.prepReviewMinutes,a.assigned),
   observedInvitesPerHour:a.missingTime?null:ratio(60*k,a.prepReviewMinutes),
   followUpComplete:a.confirmed===n&&a.uncertain===0&&a.unconfirmed===0,
   invitesPer100Confirmed:n===a.confirmed&&n?100*p:null}
}
export function conversion(rows,{asOf,windowDays=30,arms}){
 const cutoff=stamp(asOf)
 need(Array.isArray(rows)&&Number.isSafeInteger(windowDays)&&windowDays>0&&windowDays<=3650)
 const id=v=>typeof v==='string'&&v.length>0&&v.trim()===v
 need(Array.isArray(arms)&&arms.length>0&&arms.every(id)&&new Set(arms).size===arms.length)
 const receipts=new Set(),proof=new Map(),seen=new Map(),groups=new Map(arms.map(k=>[k,empty()])),overall=empty()
 let repeatedRows=0
 for(const row of rows){
  need(row&&id(row.opening)&&groups.has(row.arm)&&Array.isArray(row.interviews))
  const {opening,arm,outcome,minutes,interviews,submittedAt,observedThrough}=row
  if(seen.has(opening)){need(equal(seen.get(opening),row));repeatedRows++;continue}
  seen.set(opening,row)
  const assigned=stamp(row.assignedAt)
  need(assigned<=cutoff&&['confirmed','skipped','unconfirmed','uncertain'].includes(outcome))
  need(minutes===null||(Number.isFinite(minutes)&&minutes>=0))
  need(row.override===undefined||typeof row.override==='boolean')
  const add=(key,n=1)=>{for(const a of [groups.get(arm),overall])a[key]+=n}
  add('assigned');add(outcome)
  if(row.override)add('overrides')
  if(minutes===null)add('missingTime')
  else add('prepReviewMinutes',minutes)
  if(outcome!=='confirmed'){
   need(submittedAt==null&&observedThrough==null&&interviews.length===0)
   continue
  }
  const start=stamp(submittedAt),end=start+windowDays*day
  need(start>=assigned&&start<=cutoff&&id(row.receipt)&&id(row.version))
  need(!receipts.has(row.receipt))
  receipts.add(row.receipt)
  const through=observedThrough==null?null:stamp(observedThrough)
  need(through===null||(through>=start&&through<=cutoff))
  let first=Infinity
  for(const event of interviews){
    const t=stamp(event.at)
    need(t>=start&&t<=cutoff&&id(event.evidence))
    const prior=proof.get(event.evidence)
    need(!prior||prior.opening===opening&&prior.t===t)
    proof.set(event.evidence,{opening,t})
    first=Math.min(first,t)
  }
  if(interviews.length>1)add('repeatedInvites',interviews.length-1)
  // Membership is independent of observed success. Count the full elapsed window.
  if(end>cutoff){add('stillFollowing');if(first<=end)add('earlyInvites')}
  else if(through===null||through<end){add('unknownCoverage');if(first<=end)add('invitesWithoutCoverage')}
  else {
   add('completeWindow')
   if(first<=end)add('firstInvites')
   else if(first<Infinity)add('lateFirst')
  }
 }
 return {asOf,windowDays,repeatedRows,overall:finish(overall),
   arms:arms.map(arm=>({arm,...finish(groups.get(arm))}))}
}
