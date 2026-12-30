// Private host storage only. Never mount under a public web root or in the
// disposable browser. The caller supplies identity from the signed-in owner.
import {mkdir,lstat,readFile,readdir,open,link,unlink} from 'node:fs/promises'
import {join,isAbsolute} from 'node:path'
import {homedir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {hash} from '../review/material.mjs'
import {checkPosting,draftPacket} from './packet.mjs'

const valid=ok=>{if(!ok)throw Error('Check the saved draft, owner and posting')}
const text=(v,limit)=>typeof v==='string'&&v.trim()&&v.length<=limit&&!v.includes('\0')
const sensitive=/\b(?:password|passcode|verification code|one.time code|security code|access token|secret key|social security number)\b/i
const json=x=>JSON.parse(JSON.stringify(x))
function answers(list){
 valid(Array.isArray(list)&&list.length<=500)
 return list.map(({label,value})=>{
  valid(text(label,1800)&&!sensitive.test(label)&&typeof value==='string'&&!sensitive.test(value)&&value.length<=12000)
  return {label,value}
 })
}
async function privateDir(root){
 await mkdir(root,{mode:0o700,recursive:true})
 const s=await lstat(root)
 valid(s.isDirectory()&&s.uid===process.getuid()&&!(s.mode&0o077))
}
const version=/^[a-f0-9]{64}$/
export function draftStore(root=process.env.ASCEND_DRAFT_DIR||join(homedir(),'.local','share','ascend','drafts')){
 valid(isAbsolute(root))
 const directory=({applicant,job})=>{
  valid(text(applicant.email,320)&&applicant.profile.contact.includes(applicant.email)&&text(job.url,2048))
  return join(root,hash([applicant.email,job.url,job.reqId??'']))
 }
 async function load(context,id){
  valid(typeof id==='string'&&version.test(id))
  const dir=directory(context)
  const filename=join(dir,id+'.json')
  const info=await lstat(filename)
  valid(info.isFile()&&info.uid===process.getuid()&&!(info.mode&0o077)&&info.size<=20000000)
  const bytes=await readFile(filename)
  return decodeDraft(context,id,bytes)
 }
 async function save(context,output,opts){
  const bytes=encodeDraft(context,output,opts)
  const id=hash(bytes),dir=directory(context)
  await privateDir(root)
  await privateDir(dir)
  const tmp=join(dir,randomUUID()+'.partial')
  const h=await open(tmp,'wx',0o600)
  try{
   try{await h.writeFile(bytes);await h.sync()}finally{await h.close()}
   try{await link(tmp,join(dir,id+'.json'))}catch(e){if(e.code!=='EEXIST')throw e}
  }finally{await unlink(tmp)}
  await load(context,id)
  return id
 }
 async function list(context){
  const names=await readdir(directory(context)).catch(e=>{if(e.code==='ENOENT')return [];throw e})
  return names.filter(n=>/^[a-f0-9]{64}\.json$/.test(n)).map(n=>n.slice(0,-5))
 }
 async function restore(context,id){
  const saved=await load(context,id)
  return restoreVersion(context,saved)
 }
 return {save,load,list,restore}
}

export function decodeDraft(context,id,bytes){
  valid(bytes.length<=20000000&&hash(bytes)===id)
  const data=JSON.parse(bytes)
  valid(data.owner===hash(context.applicant.email)&&data.materials.status==='draft')
  checkPosting({externalUrl:context.job.url,...Object.fromEntries(['title','company','reqId'].map(k=>[k,context.job[k]]))},data.materials)
  const files=Object.fromEntries(Object.entries(data.files).map(([k,v])=>[k,Buffer.from(v,'base64')]))
  const bundle={files,materials:data.materials}
  for(const doc of Object.values(data.materials.documents))
   valid(files[doc.name]?.length===doc.bytes&&hash(files[doc.name])===doc.sha256)
  const stale=hash(context.applicant.profile)!==data.profile||+context.applicant.revision!==data.materials.profileRevision||hash(context.job.description||'')!==data.posting
  return {id,status:'draft',stale,bundle,answers:data.answers,review:data.review,research:data.research,trace:data.trace,
   resume:data.resume,coverLetter:data.coverLetter}
 }
export function encodeDraft(context,output,{fields=[],review=''}={}){
  const {applicant,post,job,contact}=context
  checkPosting(post,job)
  const {materials,files}=output
  const packet=draftPacket(post,applicant,materials,contact,files)
  valid(typeof review==='string'&&review.length<=100000&&!sensitive.test(review))
  const payload=json({owner:hash(applicant.email),profile:hash(applicant.profile),posting:hash(job.description||''),
   materials:{...packet,company:job.company,title:job.title},answers:answers(fields),review,
   resume:output.resume,coverLetter:output.coverLetter,research:output.research,trace:output.trace,
   files:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,v.toString('base64')]))})
  const bytes=Buffer.from(JSON.stringify(payload))
  valid(bytes.length<=20000000)
  return bytes
}
export function restoreVersion(context,saved){
  valid(!saved.stale)
  checkPosting(context.post,context.job)
  draftPacket(context.post,context.applicant,saved.bundle.materials,context.contact,saved.bundle.files)
  return saved
 }
