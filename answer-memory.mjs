import {accepts,privateStep,reusableKey,screenTime} from './screening.mjs'

const normalize=s=>String(s||'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')
// Reuse a narrow set of factual answers across roles. Exact wording alone
// isn't enough for a question about this company, compensation or motivation.
export function commonAnswer(q){
  if(!q?.label||q.personal||q.blocked||privateStep(q.label))return ''
  const label=normalize(q.label).replace(/[✱*?.:]+$/,'').trim()
  if(q.kind==='city'&&!/^(?:location \(city\)|(?:current )?city(?:,? state)?|where in the united states are you located)$/.test(label))return ''
  if(q.kind==='dial'&&label!=='phone country code')return ''
  const key=reusableKey(q)
  if(key)return key
  if(/^(?:your )?(?:github|portfolio|personal website)(?: profile)?(?: url| link)?$/.test(label))return 'link:'+label
  if(/^(?:your )?(?:legal first name|last name|zip code|postal code|state of residence|country of residence)$/.test(label))return 'fact:'+label
  if(/^how many years of (?:professional |hands-on )?experience (?:do you have )?(?:with|in|using) [a-z0-9+#. -]{1,50}(?: do you have)?$/.test(label)&&
    !/\b(our|company|us|this|here|role|employer|industry)\b/.test(label))return 'years:'+label
  return ''
}
export function answerId(job,q){
  const common=commonAnswer(q)
  if(common)return 'common:'+common
  return JSON.stringify([job.id,job.url,job.reqId,job.company,job.title,q.key,q.kind,normalize(q.label)])
}
export const answerIndex=data=>new Map((data.answerBook||[]).map(item=>[item.id,item]))
const eligible=check=>check?.screen&&!check.reason&&!check.liveTitle&&Array.isArray(check.questions)&&
  Number.isFinite(check.at)&&Date.now()-check.at<screenTime

export function collectAnswers(rows,index){
  const changes=new Map(),seen=new Map(),conflicts=new Set()
  for(const {job,check} of rows){
    if(!job.id||!eligible(check))continue
    check.questions.forEach((q,i)=>{
      const value=check.answers[i]
      if(!q.label||!accepts(q,value)||value.includes('\0'))return
      const id=answerId(job,q)
      if(seen.has(id)&&seen.get(id)!==value)conflicts.add(q.label)
      seen.set(id,value)
      if(index.get(id)?.value===value)return
      changes.set(id,{id,label:q.label,value,savedAt:new Date().toISOString(),
        ...(commonAnswer(q)?{}:{company:job.company,title:job.title})})
    })
  }
  return {changes,conflicts:[...conflicts],count:seen.size}
}
export function withAnswers(data,{changes,conflicts}){
  if(conflicts.length)throw Error('Resolve different answers for “'+conflicts[0]+'” before saving together.')
  const book=answerIndex(data)
  for(const [id,entry] of changes)book.set(id,entry)
  return {...data,answerBook:[...book.values()]}
}
export function restoreAnswers(job,check,index){
  if(!eligible(check)||check.confirmed||!index.size)return check
  const answers=[...check.answers],origins={...check.origins},restored={...check.restored}
  let added=false
  check.questions.forEach((q,i)=>{
    if(check.edited?.[i]||answers[i]&&!restored[i])return
    const entry=index.get(answerId(job,q))
    if(!entry||answers[i]===entry.value||!accepts(q,entry.value))return
    answers[i]=entry.value
    origins[i]=entry.company?'Saved for this role':'Saved answer'
    restored[i]=true
    added=true
  })
  return added?{...check,answers,origins,restored,confirmed:false}:check
}
