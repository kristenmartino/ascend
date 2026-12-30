import test from 'node:test'
import assert from 'node:assert/strict'
import {cloudStore} from './cloud-store.mjs'
import {readLibrary,openPacket} from './library.mjs'
import {preparePrivate} from './hosted.mjs'
import {hash} from '../review/material.mjs'

const owner='00000000-0000-4000-8000-000000000001'
const config={base:'https://fiction.supabase.co',key:'test',owner,authorization:'Bearer test'}
const session={access_token:'test',user:{id:owner}}
const bytes=Buffer.from('%PDF-1.4 fixture')
const job={url:'https://example.invalid/a',company:'Example',title:'Buyer'}
const email='alex@example.invalid'
const context={post:{...job,externalUrl:job.url},job,applicant:{email,profile:{contact:email},matches:0,revision:7},contact:{'Email address':email}}
const output={files:{'draft.pdf':bytes},materials:{...job,status:'draft',profileRevision:7,documents:{resume:{bytes:bytes.length,name:'draft.pdf',sha256:hash(bytes)}}}}
function portal(){
 const rows=[]
 const request=async(url,options)=>{
  assert.equal(options.headers.Authorization,'Bearer test')
  assert.equal(options.cache,'no-store')
  assert.equal(options.redirect,'error')
  const u=new URL(url)
  assert.equal(u.origin,config.base)
  assert.equal(u.pathname,'/rest/v1/application_drafts')
  if(options.method==='POST'){
   const item=JSON.parse(options.body)
   assert.deepEqual(Object.keys(item).sort(),['payload','version_id'])
   if(rows.some(r=>r.version_id===item.version_id))return new Response(null,{status:409})
   rows.push({...item,owner_id:owner})
   return new Response(null,{status:201})
  }
  assert.equal(u.searchParams.get('owner_id'),'eq.'+owner)
  const id=u.searchParams.get('version_id')
  if(!id)assert(!u.searchParams.get('select').includes('payload'))
  return Response.json(rows.filter(x=>!id||id==='eq.'+x.version_id))
 }
 return {request,rows}
}
test('independent library reopens exact versions without a portal, a stored session or an AI request',async()=>{
 const {request,rows}=portal()
 const store=cloudStore({...config,request})
 const fields=[{label:'Schedule',value:'Day'},{label:'Preference',value:''}]
 const id=await store.save(context,output,{fields})
 assert.equal(await store.save(context,output,{fields}),id)
 assert.notEqual(await store.save(context,output,{review:'Reviewed fields',fields}),id)
 assert.equal((await readLibrary(config,session,'list',0,request)).length,2)
 const opened=await readLibrary(config,session,'open',id,request)
 assert.deepEqual(Buffer.from(opened.documents[0].bytes),bytes)
 assert.deepEqual(opened.answers,fields)
 rows[0].owner_id=owner.slice(0,-1)+'2'
 await assert.rejects(readLibrary(config,session,'open',id,request))
 await assert.rejects(store.restore(context,id))
})
test('a lost response, wrong version, altered answer or invalid PDF never returns a saved success',async()=>{
 const {request,rows}=portal()
 const store=cloudStore({...config,request})
 const id=await store.save(context,output)
 const altered=JSON.parse(rows[0].payload)
 altered.answers.push({label:'Travel',value:'Yes'})
 await assert.rejects(openPacket(id,JSON.stringify(altered)))
 altered.files['draft.pdf']=Buffer.from('%PDF-1.4 altered').toString('base64')
 const wrong=JSON.stringify(altered)
 await assert.rejects(openPacket(hash(Buffer.from(wrong)),wrong))
 rows[0].payload=wrong
 await assert.rejects(store.save(context,output))
 await assert.rejects(readLibrary(config,session,'open',id,request))
 const lost=cloudStore({...config,request:async()=>{throw Error('offline')}})
 await assert.rejects(lost.save(context,output))
})
test('preparation refuses a foreign origin and an unauthorized envelope before any read',async()=>{
 let calls=0
 const signal=AbortSignal.timeout(3000)
 const env={VERCEL_ENV:'production',NEXT_PUBLIC_SUPABASE_URL:config.base,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'key',ASCEND_AI_ENABLED:'1',
 ASCEND_AI_MEMBERS:owner,ASCEND_AI_OPENAI:'x'.repeat(64),ASCEND_AI_GEMINI:'x'.repeat(64)}
 for(const origin of ['https://ascend.kristenmartino.ai','https://other.invalid']){
  const headers={origin,host:'ascend.kristenmartino.ai','sec-fetch-site':'same-origin','content-type':'application/json',authorization:'Bearer test'}
  await assert.rejects(preparePrivate({signal,headers,body:{action:'prepare-private-draft',jobId:'one',revision:1,send:true}},env,()=>{calls++}))
 }
 assert.equal(calls,0)
})
