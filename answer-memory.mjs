import {workKeys,binaryAnswer,optionFor} from './us-work.mjs'
import {accepts,privateStep,reusableKey,screenTime} from './screening.mjs'

const normalize=s=>String(s||'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')
// Reuse a narrow set of factual answers across roles. Exact wording alone
// isn't enough for a question about this company, compensation or motivation.
export function commonAnswer(q,job={}){
  if(!q?.label||q.personal||q.blocked||privateStep(q.label))return ''
  const label=normalize(q.label).replace(/[✱*?.:]+$/,'').trim()
  if(q.kind==='city'&&!/^(?:location \(city\)|(?:current )?city(?:,? state)?|where in the united states are you located)$/.test(label))return ''
  if(q.kind==='dial'&&label!=='phone country code')return ''
  const key=reusableKey(q,job)
  if(key)return key
  if(/^(?:your )?(?:github|portfolio|personal website)(?: profile)?(?: url| link)?$/.test(label))return 'link:'+label
  if(/^(?:your )?(?:legal first name|last name|zip code|postal code|state of residence|country of residence)$/.test(label))return 'fact:'+label
  if(/^how many years of (?:professional |hands-on )?experience (?:do you have )?(?:with|in|using) [a-z0-9+#. -]{1,50}(?: do you have)?$/.test(label)&&
    !/\b(our|company|us|this|here|role|employer|industry)\b/.test(label))return 'years:'+label
  return ''
}
export function answerId(job,q){
  const common=commonAnswer(q,job)
  if(common)return 'common:'+common
  return JSON.stringify([job.id,job.url,job.reqId,job.company,job.title,q.key,q.kind,normalize(q.label)])
}
export const answerIndex=data=>new Map((data.answerBook||[]).map(item=>[item.id,item]))
const eligible=check=>check?.screen&&!check.reason&&!check.liveTitle&&Array.isArray(check.questions)&&
  Number.isFinite(check.at)&&Date.now()-check.at<screenTime

// A combined No covers both time periods. A single period never implies
// the other. Convert the stored fact into the exact option on this form.
export function savedAnswer(job,q,index){
  const id=answerId(job,q),key=commonAnswer(q,job)
  let entry=index.get(id)
  if(['sponsorNowUS','sponsorFutureUS','sponsorGeneralUS'].includes(key)){
    const both=index.get('common:sponsorUS')
    // Older versions filed untimed questions under now or future. Do not
    // promote their answers into time-specific facts or rewrite the book.
    const period=k=>{
      const fact=index.get('common:'+k)
      if(fact?.label&&commonAnswer({...q,label:fact.label},job)==='sponsorGeneralUS')return
      return fact
    }
    if(key==='sponsorGeneralUS'){
      const now=period('sponsorNowUS'),future=period('sponsorFutureUS')
      const values=new Set([entry,both,now,future].filter(Boolean).map(f=>f.value))
      if(values.size>1)return
      if(!entry&&both?.value==='No')entry=both
      if(!entry&&now?.value==='No'&&future?.value==='No')entry=now
    }else{
      entry=period(key)
      if(!entry&&both?.value==='No')entry=both
    }
  }
  if(!entry||!workKeys.has(key))return entry
  const value=optionFor(key,entry.value,q)
  return value?{...entry,value}:undefined
}
export function collectAnswers(rows,index){
  const changes=new Map(),seen=new Map(),conflicts=new Set()
  for(const {job,check} of rows){
    if(!job.id||!eligible(check))continue
    check.questions.forEach((q,i)=>{
      const value=check.answers[i]
      if(!q.label||!accepts(q,value)||value.includes('\0'))return
      const key=commonAnswer(q,job),id=answerId(job,q)
      const canonical=workKeys.has(key)?binaryAnswer(key,value):value
      if(!canonical)return
      if(seen.has(id)&&seen.get(id)!==canonical)conflicts.add(q.label)
      seen.set(id,canonical)
      if(savedAnswer(job,q,index)?.value===value)return
      changes.set(id,{id,label:q.label,value:canonical,savedAt:new Date().toISOString(),
        ...(commonAnswer(q,job)?{}:{company:job.company,title:job.title})})
    })
  }
  if(seen.get('common:sponsorUS')==='No'&&['sponsorNowUS','sponsorFutureUS'].some(k=>seen.get('common:'+k)==='Yes'))conflicts.add('U.S. sponsorship')
  return {changes,conflicts:[...conflicts],count:seen.size}
}
export function withAnswers(data,{changes,conflicts}){
  if(conflicts.length)throw Error('Resolve different answers for “'+conflicts[0]+'” before saving together.')
  const book=answerIndex(data)
  if(changes.get('common:sponsorUS')?.value==='No'){
    for(const k of ['sponsorNowUS','sponsorFutureUS'])book.delete('common:'+k)
  }
  for(const [id,entry] of changes){
    if(['common:sponsorNowUS','common:sponsorFutureUS'].includes(id)&&entry.value==='Yes'&&book.get('common:sponsorUS')?.value==='No')book.delete('common:sponsorUS')
    book.set(id,entry)
  }
  return {...data,answerBook:[...book.values()]}
}
export function restoreAnswers(job,check,index){
  if(!eligible(check)||check.confirmed||!index.size)return check
  const answers=[...check.answers],origins={...check.origins},restored={...check.restored}
  let added=false
  check.questions.forEach((q,i)=>{
    if(check.edited?.[i]||answers[i]&&!restored[i])return
    const entry=savedAnswer(job,q,index)
    if(!entry||answers[i]===entry.value||!accepts(q,entry.value))return
    answers[i]=entry.value
    origins[i]=entry.company?'Saved for this role':'Saved answer'
    restored[i]=true
    added=true
  })
  return added?{...check,answers,origins,restored,confirmed:false}:check
}
