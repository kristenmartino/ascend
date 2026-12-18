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
export const currentForm=check=>check?.screen&&!check.reason&&!check.liveTitle&&!check.blocked&&
  Array.isArray(check.questions)&&Array.isArray(check.answers)&&check.questions.length===check.answers.length&&
  Number.isFinite(check.at)&&check.at<=Date.now()+30000&&Date.now()-check.at<screenTime

// A failed U.S. match must not fall through to an exact role match.
export function canRemember(q,job){
  if(typeof q?.label!=='string'||!q.label.trim()||q.personal||q.blocked||privateStep(q.label)||
    !['text','textarea','combo','select-one','radio','number','range','city','url','tel','email','dial'].includes(q.kind))return false
  if(workKeys.has(commonAnswer(q,job)))return true
  if(workKeys.has(commonAnswer(q,{...job,country:'US',location:''})))return false
  return !/\b(citizen\w*|clearance|visa\w*|sponsor\w*|immigration|authori[sz]\w*|eligib\w*|work permit|right to work|residency status|relocat\w*|nationality|ethnicity|ssn|conviction\w*|criminal|marital|demographic\w*|age|disabl\w*|voluntary disclosure)\b/i.test(normalize(q.label))
}
const sponsorship=['sponsorUS','sponsorNowUS','sponsorFutureUS','sponsorGeneralUS'].map(k=>'common:'+k)
export function sponsorConflict(index){
  const [both,now,future,general]=sponsorship.map(id=>index.get(id)?.value)
  return (both==='No'&&[now,future].includes('Yes'))||
    (both==='Yes'&&now==='No'&&future==='No')||
    (!!general&&[both,now,future].some(v=>v&&v!==general))
}
export function answerScope(entry){
  if(entry.id.startsWith('draft:'))return 'Reference draft · Never fills forms'
  if(entry.id.startsWith('common:'))return workKeys.has(entry.id.slice(7))?'U.S. only · Matching question':sessionPreference(entry)?'Reusable · Matching question':'Shared reference'
  return 'This role only · '+[entry.company,entry.title].filter(Boolean).join(' · ')
}

// A combined No covers both time periods. A single period never implies
// the other. Convert the stored fact into the exact option on this form.
export function savedAnswer(job,q,index){
  if(!canRemember(q,job))return
  const id=answerId(job,q),key=commonAnswer(q,job)
  if(sponsorship.includes(id)&&sponsorConflict(index))return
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
    if(!job.id||!currentForm(check)){
      if(rows.length>1)conflicts.add('Expired or changed form')
      continue
    }
    check.questions.forEach((q,i)=>{
      const value=check.answers[i]
      if(!canRemember(q,job)||!accepts(q,value)||value.includes('\0'))return
      const key=commonAnswer(q,job),id=answerId(job,q)
      const canonical=workKeys.has(key)?binaryAnswer(key,value):value
      if(!canonical||(workKeys.has(key)&&!optionFor(key,canonical,q)))return
      if(seen.has(id)&&seen.get(id)!==canonical)conflicts.add(q.label)
      seen.set(id,canonical)
      if(savedAnswer(job,q,index)?.value===value&&!check.edited?.[i])return
      if(index.get(id)?.value===canonical)return
      changes.set(id,{id,label:q.label,value:canonical,savedAt:new Date().toISOString(),
        ...(commonAnswer(q,job)?{}:{company:job.company,title:job.title})})
    })
  }
  if(sponsorship.some(id=>seen.has(id))&&sponsorConflict(new Map([...index,...changes])))
    conflicts.add('U.S. sponsorship')
  return {changes,conflicts:[...conflicts],count:seen.size}
}
export function withAnswers(data,{changes,conflicts}){
  if(conflicts.length)throw Error('Resolve different answers for “'+conflicts[0]+'” before saving together.')
  const book=answerIndex(data)
  for(const [id,entry] of changes)book.set(id,entry)
  if(sponsorship.some(id=>changes.has(id))&&sponsorConflict(book))
    throw Error('Review the saved U.S. sponsorship answers before making this change.')
  return {...data,answerBook:[...book.values()]}
}
export function restoreAnswers(job,check,index){
  if(!currentForm(check)||check.confirmed||!index.size)return check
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

// The shared JSON store cannot establish provenance. Never infer approval
// from a flag in that store. Only live, explicit choices can seed this view.
export function sessionPreference(entry){
  if(!entry||typeof entry.id!=='string'||typeof entry.label!=='string'||typeof entry.value!=='string'||!entry.value.trim()||entry.value.includes('\0'))return false
  if(entry.id.startsWith('common:')){
    const key=entry.id.slice(7)
    if(workKeys.has(key))return ['Yes','No'].includes(entry.value)&&
      commonAnswer({label:entry.label,kind:'text'},{country:'US'})===key
    const kind=key==='phone-country'?'dial':key==='city'?'city':'url'
    if(commonAnswer({label:entry.label,kind})!==key)return false
    if(key==='linkedin')return /^https:\/\/(www\.)?linkedin\.com\/in\/[a-z0-9_-]+\/?$/i.test(entry.value)
    if(key==='city')return /^[a-z .'-]+, [a-z .'-]+$/i.test(entry.value)&&entry.value.length<=100
    return key==='phone-country'&&/^([a-z ]+ )?\+\d{1,4}$/i.test(entry.value)
  }
  if(!/^\s*(?:what (?:is|are) your )?(?:desired|expected|minimum|target|requested)?\s*(?:annual |base |hourly )?(?:salary|pay|compensation|rate)(?: expectations?)?\s*[?:*]*$/i.test(entry.label))return false
  try{
    const id=JSON.parse(entry.id)
    return Array.isArray(id)&&id.length===8&&id[7]===normalize(entry.label)&&
      id[3]===entry.company&&id[4]===entry.title&&/^\d+(?:\.\d+)?$/.test(entry.value)
  }catch{return false}
}

// Recheck a form without resurrecting a previously filled field. Preserve
// deliberate blanks, typed answers and unrelated suggestions.
export function recheckValues(previous,check){
  const same=!!check.digest&&check.digest===previous?.digest&&
    JSON.stringify(previous.questions)===JSON.stringify(check.questions)
  const answers=check.questions.map((_,i)=>same&&(previous.edited?.[i]||!previous.restored?.[i])?previous.answers[i]:'')
  const origins=same?{...previous.origins}:{}
  if(same)for(const i in previous.restored)delete origins[i]
  return {...check,answers,origins,edited:same?previous.edited:{},restored:{},confirmed:false}
}
