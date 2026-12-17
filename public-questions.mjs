import {createHash} from 'node:crypto'
import {publicPosting,fitsJob} from './posting.mjs'
import {privateStep} from './screening.mjs'
import {menuInspection} from './greenhouse-review.mjs'
import {launchBrowser,inspectDirect} from './employer-browser.mjs'

const ordinary=new Map([['first_name','input_text'],['last_name','input_text'],['email','input_text'],['phone','input_text'],['resume','input_file'],['cover_letter','input_file']])
const manual={reason:'questions'}
const text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=700

// Private review only. Never accept a form endpoint or applicant data from the client.
export function greenhouseQuestions(target,job,record){
  const link=publicPosting(target.url)
  if(link?.provider!=='greenhouse'||target.url!==link.url||String(record?.id)!==link.id||
    publicPosting(record.absolute_url)?.url!==link.url||
    !fitsJob({...job,url:link.url},{url:link.url,company:record.company_name,title:record.title,description:record.content})||
    (job.reqId&&record.requisition_id&&![link.id,String(record.requisition_id)].includes(job.reqId.trim())))return {reason:'changed'}
  if(record.application_deadline&&!(Date.parse(record.application_deadline)>Date.now()))return {reason:'closed'}
  if(!Array.isArray(record.questions)||!record.questions.length||record.questions.length>100||
    (record.location_questions||[]).some(q=>q.required)||record.compliance||
    record.demographic_questions?.questions?.some(q=>q.required)||
    (record.data_compliance||[]).some(c=>c.requires_consent||c.requires_processing_consent||c.requires_retention_consent))return manual
  const questions=[],seen=new Set()
  let letter=false
  for(const q of record.questions){
    if(!text(q.label)||!Array.isArray(q.fields)||!q.fields.length||typeof q.required!=='boolean')return manual
    const [field]=q.fields
    const key=field.name
    if(!text(key)||seen.has(key))return manual
    seen.add(key)
    if(ordinary.has(key)){
      const file=ordinary.get(key)==='input_file'
      if(field.type!==ordinary.get(key)||q.fields.length>1&&(!file||q.fields.length!==2||
        q.fields[1].name!==key+'_text'||q.fields[1].type!=='textarea'))return manual
      if(key==='cover_letter'){
        if(q.required&&!job.hasLetter)return {reason:'letter'}
        letter=!!job.hasLetter
      }
      continue
    }
    if(!q.required)continue
    if(q.fields.length!==1||!/^question_\d+$/.test(key)||q.description||privateStep(q.label))return manual
    const kind=({input_text:'text',textarea:'textarea',multi_value_single_select:'select-one'})[field.type]
    if(!['text','textarea','select-one'].includes(kind))return manual
    const choices=[]
    if(kind==='select-one'){
      const ids=new Set()
      if(!Array.isArray(field.values)||field.values.length<2||field.values.length>110)return manual
      for(const {label,value} of field.values){
        if(!text(label)||privateStep(label)||(!text(value)&&!Number.isSafeInteger(value))||ids.has(String(value)))return manual
        ids.add(String(value));choices.push(label)
      }
      if(new Set(choices.map(c=>c.trim().toLowerCase())).size!==choices.length)return manual
    }else if(field.values?.length)return manual
    questions.push({kind,key,label:q.label,choices,limit:2500})
  }
  if(questions.length>40||!['first_name','last_name','email','resume'].every(k=>seen.has(k)))return manual
  // Only opaque hashes of provider identifiers reach the review UI.
  const digest=createHash('sha256').update(JSON.stringify([target.url,record.title,record.company_name,
    record.requisition_id,record.questions,record.location_questions,record.data_compliance,letter])).digest('hex')
  return {screen:true,questions,confirmedEmpty:questions.length===0,letter,digest,at:Date.now()}
}

export async function privateInspection(target,job,request=fetch){
  if(target.provider==='lever')return inspectDirect(target,job,true)
  const link=publicPosting(target.url)
  if(target.provider!=='greenhouse'||link?.provider!=='greenhouse'||target.url!==link.url)return manual
  const response=await request(link.target+'?questions=true',{method:'GET',redirect:'error',credentials:'omit',
    cache:'no-store',signal:AbortSignal.timeout(12000),headers:{Accept:'application/json'}})
  if(response.status===404||response.status===410)return {reason:'closed'}
  if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))return {reason:'unavailable'}
  const body=await response.text()
  if(body.length>2000000)return manual
  const record=JSON.parse(body)
  const result=greenhouseQuestions(target,job,record)
  if(result.reason==='questions'&&Array.isArray(record.compliance)&&record.compliance.length){
    return menuInspection(target,job,record,greenhouseQuestions,launchBrowser)
  }
  return result
}
