import {createHash} from 'node:crypto'
import {publicPosting} from '../posting.mjs'
import {accepts,privateStep} from '../screening.mjs'

const canonical=value=>Buffer.isBuffer(value)?value.toString("base64"):Array.isArray(value)?value.map(canonical):
  value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value
export const hash=value=>createHash('sha256').update(Buffer.isBuffer(value)?value:JSON.stringify(canonical(value))).digest('hex')
export class Refused extends Error {}
export function requireThat(test,code){if(!test)throw new Refused(code)}
export function destination(url){
  const p=publicPosting(url)
  requireThat(p&&['greenhouse','lever'].includes(p.provider),'unsupported')
  return p.target
}
export function attachment(base64){
  requireThat(typeof base64==='string'&&base64.length<=7_000_000,'document')
  const bytes=Buffer.from(base64,'base64')
  requireThat(bytes.toString('base64')===base64&&bytes.subarray(0,5).toString()==='%PDF-'&&
    bytes.subarray(-128).toString('latin1').trimEnd().endsWith('%%EOF'),'document')
  return bytes
}
// Only the applicant supplies materials. Destination, contact, field mapping
// and prior history come from a trusted record, never from a client claim.
export function snapshot({job,contact,form}){
  const {id,url,title,company,reqId}=job
  const {questions,letter,digest}=form
  const {first,last,email,phone}=contact
  requireThat([id,url,title,company,first,last,email,phone].every(v=>typeof v==='string'&&v.trim()),'applicant')
  requireThat(typeof letter==='boolean'&&/^[a-f0-9]{64}$/.test(digest)&&Array.isArray(questions),'form')
  return {id,url,title,company,reqId:reqId??'',destination:destination(url),contact:{first,last,email,phone},questions,letter,digest}
}
export function material(context,input){
  const record=snapshot(context)
  const {answers,resume,coverLetter}=input
  requireThat(Array.isArray(answers)&&answers.every(a=>typeof a==='string')&&
    record.questions.length===answers.length&&answers.length<=40&&Buffer.byteLength(JSON.stringify(answers))<=3000&&
    record.questions.every((q,i)=>!q.personal&&!q.blocked&&!privateStep(q.label)&&accepts(q,answers[i])),'answers')
  attachment(resume)
  if(record.letter)attachment(coverLetter)
  else requireThat(!coverLetter,'document')
  return {record,answers,files:{resume,...(record.letter?{coverLetter}:{})}}
}
export function deliveryCard(packet,revision,at){
  const {record:r,answers,files}=packet
  const {url,title,company,reqId,contact}=r
  return {questions:r.questions,target:{url,provider:publicPosting(url).provider,screen:{digest:r.digest,letter:r.letter,at,answers}},
    docs:{...contact,url,title,company,reqId,version:revision,resume:'reviewed PDF',coverLetter:r.letter?'reviewed PDF':''},
    files:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,attachment(v)]))}
}
