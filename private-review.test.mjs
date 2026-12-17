import test from 'node:test'
import assert from 'node:assert/strict'
import {greenhouseQuestions,privateInspection} from './public-questions.mjs'
import {validDraft} from './question-review.mjs'
import {privateReview} from './private-review.mjs'
import {makePdf} from './application-pdf.mjs'
import {records} from './career-store.mjs'

const url='https://job-boards.greenhouse.io/fiction/jobs/12345'
const target={provider:'greenhouse',url}
const material={company:'Test Fiction',title:'Shipping Clerk',url,reqId:'A5',resume:'Fiction',coverLetter:'Letter',answers:'Shared notes'}
const job={...material,id:'j1',status:'Approved',versions:[{...material,number:1,approvedBy:'test',approvedAt:'2026-01-01'}]}
const choices=(label,key)=>({required:true,label,fields:[{name:'question_'+key,type:'multi_value_single_select',values:[{label:'Yes',value:1},{label:'No',value:0}]}]})
function source(){
  const questions=['first_name','last_name','email','resume','cover_letter'].map((name,i)=>({
    required:i<4,label:name,fields:[{name,type:i<3?'input_text':'input_file'}]}))
  questions.push(choices('Will you now or in the future require sponsorship?',1),
    choices('Do you currently require sponsorship?',2),choices('Will you require sponsorship in the future?',3))
  return {id:12345,title:job.title,company_name:job.company,absolute_url:url,requisition_id:'A5',
    content:'This is fictional.',questions,data_compliance:[]}
}
const inspect=record=>greenhouseQuestions(target,{...job,hasLetter:true},record)

test('private reader uses the canonical public GET only and retains ordered choices',async()=>{
  const report=await privateInspection(target,{...job,hasLetter:true},async(link,init)=>{
    assert.equal(link,'https://boards-api.greenhouse.io/v1/boards/fiction/jobs/12345?questions=true')
    assert.equal(init.method,'GET');assert.equal(init.credentials,'omit');assert.equal(init.body,undefined)
    assert.deepEqual(init.headers,{Accept:'application/json'})
    return Response.json(source())
  })
  assert.equal(report.letter,true);assert.equal(report.questions.length,3)
  assert(!JSON.stringify(report).includes(job.answers))
  assert(validDraft(job,report,['Yes','No','Yes'],true))
  assert(!validDraft(job,report,['Yes','No','No'],true))
  assert(validDraft(job,report,['','No','']))
  assert(!validDraft(job,report,['','No',''],true))
  const other=source();other.questions.at(-1).fields[0].values[0].value=8
  assert.notEqual(inspect(other).digest,report.digest)
})
test('unsupported, mismatched or incomplete postings cannot produce a verified empty form',()=>{
  for(const mutate of [
    d=>d.company_name='Other',d=>d.id=10,d=>d.title='Changed',d=>d.requisition_id='Q1',
    d=>d.questions=[],d=>d.questions.splice(0,1),d=>d.questions.at(-1).label='I agree to the terms',
    d=>d.questions.at(-1).fields[0].values[0].value=0,
    d=>d.data_compliance.push({requires_consent:true}),d=>d.questions.at(-1).fields[0].type='input_file'
  ]){
    const d=source();mutate(d);assert(!inspect(d).screen)
  }
  const d=source();d.questions.length=5
  assert.equal(inspect(d).confirmedEmpty,true)
})
test('workspace change during an inspection stops before accessing private data',async()=>{
  const snapshot={data:{jobs:[job]},revision:2}
  let accesses=0
  await assert.rejects(privateReview({config:{},auth:{user:{id:'actor'}},snapshot,scan:async()=>inspect(source()),
    latest:async()=>({...snapshot,revision:3}),active:()=>true,request:()=>accesses++},job.id,1,'read'))
  assert.equal(accesses,0)
})
test('ordinary career views and writers exclude private review records',async()=>{
  const args=[{base:'https://test.invalid',key:'test'},{user:{id:'actor'},access_token:'fiction'}]
  await records(...args,undefined,async link=>{
    assert.equal(new URL(link).searchParams.get('record_key'),'not.like.v:screen1:*')
    return Response.json([])
  })
  await assert.rejects(records(...args,[{key:'v:screen1:test',data:{}}],()=>assert.fail()))
})
test('PDF content stays stable for the same approved source',async()=>{
  const docs={...material,first:'Test',last:'Fiction'}
  const a=await makePdf(docs)
  await new Promise(resolve=>setTimeout(resolve,1050))
  assert.deepEqual(await makePdf(docs),a)
  assert.notDeepEqual(await makePdf({...docs,resume:'Edited'}),a)
})

test('Lever includes a starred first-line question alongside other required fields',async t=>{
  if(!process.env.ASCEND_TEST_CHROME)return t.skip('Set ASCEND_TEST_CHROME for the browser check.')
  const {default:puppeteer}=await import('puppeteer-core')
  const {screenPage}=await import('./employer-questions.mjs')
  const browser=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,headless:true,pipe:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:1']})
  try{
    const page=await browser.newPage()
    await page.setOfflineMode(true)
    for(const label of ['Project example','I agree to the terms']){
      await page.setContent('<form id="application-form"><li class="application-question">'+label+' ✱<div><input name="example"></div></li><label>Other ✱<input name="other" required></label></form>')
      const report=await screenPage(page,{provider:'lever',url:'https://example.invalid',title:'example'})
      assert.deepEqual(report.questions.map(q=>q.label),[label,'Other'])
      assert.equal(!!report.blocked,label.startsWith('I agree'))
    }
  }finally{await browser.close()}
})

test('each private save carries the inspected workspace revision without storing it in drafts',async()=>{
  const {saveReview}=await import('./private-review-store.mjs')
  const auth={user:{id:'sample'},access_token:'fixture'}
  const binding={jobId:'one',version:1,digest:'1'.repeat(64),materialDigest:'2'.repeat(64)}
  const config={base:'https://example.invalid',key:'fixture',screenRevision:5}
  let stored=null
  const methods=[]
  async function request(link,{method,headers,body}){
    if(method==='GET'){
      assert(!headers['x-ascend-screen-v1'])
      return Response.json(link.includes('/members?')?[auth.user]:stored?[stored]:[])
    }
    methods.push(method)
    assert.deepEqual(JSON.parse(headers['x-ascend-screen-v1']),{...binding,revision:5})
    stored={owner_id:auth.user.id,revision:1,...stored,...JSON.parse(body)}
    assert(!('revision' in JSON.parse(stored.payload)))
    return Response.json([stored])
  }
  for(const revision of [0,1])await saveReview(config,auth,binding,{revision,answers:['Example']},request)
  assert.deepEqual(methods,['POST','PATCH'])
})

test('a last-moment shared edit invalidates approval on reopen without losing private answers',async()=>{
  const {packet}=await import('./delivery.mjs')
  const {createHash}=await import('node:crypto')
  const resume='TEST FICTION\nMadison, WI | 202-555-0100 | test@example.invalid\n\nEXPERIENCE\n'+'Weekly reporting and inventory counts. '.repeat(6)
  const role={...job,resume,versions:[{...job.versions[0],resume}]}
  const shared=revision=>({data:{jobs:[role],notes:'Unrelated edit '+revision},revision})
  const report=inspect(source())
  const answers=['Yes','No','Yes']
  const docs=packet(role,'test@example.invalid')
  const files=await Promise.all(['resume','coverLetter'].map(async kind=>{
    const pdf=await makePdf(docs,kind)
    return {kind,sha256:createHash('sha256').update(pdf).digest('hex'),size:pdf.length}
  }))
  let current=shared(7),stored=null,writes=0
  async function request(link,{method,headers,body}){
    if(method==='GET')return Response.json(link.includes('/members?')?[{id:'actor'}]:stored?[stored]:[])
    assert.equal(JSON.parse(headers['x-ascend-screen-v1']).revision,current.revision)
    if(++writes===2)current=shared(8)
    stored={owner_id:'actor',revision:1,...stored,...JSON.parse(body)}
    return Response.json([stored])
  }
  const review=(action,revision)=>privateReview({
    config:{base:'https://fixture.invalid',key:'fixture'},auth:{user:{id:'actor'},access_token:'fixture'},
    snapshot:structuredClone(current),scan:async()=>report,latest:async()=>current,active:()=>true,request
  },role.id,1,action,{revision,answers,digest:report.digest,files,until:Date.now()+120000})
  await review('save',0)
  await assert.rejects(review('approve',1))
  assert(JSON.parse(stored.payload).approval)
  const reopened=await review('read')
  assert.deepEqual(reopened.answers,answers)
  assert.equal(reopened.reviewedAt,undefined)
  const approved=await review('approve',2)
  assert(approved.reviewedAt)
  assert.equal((await review('read')).reviewedAt,approved.reviewedAt)
  current=shared(9)
  const after=await review('read')
  assert.deepEqual(after.answers,answers)
  assert.equal(after.reviewedAt,undefined)
  assert.equal(writes,3)
})
