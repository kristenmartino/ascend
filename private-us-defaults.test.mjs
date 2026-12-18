import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {newAnswers,currentChoices,blankDefaults} from './private-us-defaults.mjs'
import {records,localRecords} from './career-store.mjs'

const auth='Are you currently authorized to work in the USA?'
const visa='Do you need employment visa sponsorship in the US now or in the future?'
const promptsOf=(reverse=false)=>[...(reverse?[visa,auth]:[auth,visa]),'Describe a change','Describe a goal']
const make=(reverse=false)=>({
  draft:{questions:promptsOf(reverse).map((prompt,i)=>({prompt,required:true,answer:i<2?'':'Example '+i}))},
  listing:{country:'US'},options:[['Yes','No'],['Yes','No'],[],[]]
})
test('new suggestions require unique matching questions, two choices, US scope and blank editable answers',()=>{
  const p=make()
  for(const workUS of ['Yes','No',''])for(const sponsorUS of ['Yes','No','']){
    const prefs={workUS,sponsorUS}
    const values=newAnswers(p,prefs)
    assert.deepEqual(values,[workUS,sponsorUS,'Example 2','Example 3'])
    assert.deepEqual(currentChoices(p,values),prefs)
    assert.deepEqual(newAnswers(make(true),prefs).slice(0,2),[sponsorUS,workUS])
  }
  const both={workUS:'No',sponsorUS:'Yes'}
  assert.deepEqual(newAnswers(p,null).slice(0,2),['',''])
  for(const mutate of [q=>q.disabled=true,q=>q.editable=false,q=>q.country='CA',q=>q.required=false,
    q=>q.prompt='Are you a United States citizen?']){
    const alt=make();mutate(alt.draft.questions[0])
    assert.equal(newAnswers(alt,both)[0],'')
  }
  const alt=make()
  alt.draft.questions[0].answer='Yes'
  assert.equal(newAnswers(alt,both)[0],'Yes')
  for(const options of [['Yes','Yes'],['No','Yes','Maybe'],[],null]){
    alt.options[1]=options
    assert.equal(newAnswers(alt,both)[1],'')
  }
  p.draft.questions[2].prompt=visa
  assert.equal(newAnswers(p,both)[1],'')
  p.listing.country='CA'
  assert.deepEqual(newAnswers(p,both).slice(0,2),['',''])
})
const digest=b=>createHash('sha256').update(b).digest('hex')
const source=path=>readFileSync(new URL(path,import.meta.url),'utf8')
const moduleURL=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64')
const email='owner@example.invalid'
async function fixture(id,reverse,revised=false,basePin=null,next=null,contact={}){
  const {draft,listing,options}=make(reverse)
  const pdf=Buffer.from('%PDF-fictional-'+id+(revised?'-changed':''))
  const resume={filename:'Synthetic.pdf',bytes:pdf.length,sha256:digest(pdf)}
  const posting='https://example.invalid/'+id,destination=posting+'/apply'
  Object.assign(draft,{contact:{name:'Owner',email:revised?email:'prior@example.invalid',...contact},role:id,posting,destination,resume,status:'local draft',approval:false,submission:false,
    historyVerified:false,locationSelectionVerified:false})
  Object.assign(listing,{text:id,hostedUrl:posting,applyUrl:destination})
  const prompts=['Questions',...draft.questions.flatMap((q,i)=>[q.prompt,'✱',...options[i]]),
    'We may use artificial intelligence.'].join('\n')
  const draftText=JSON.stringify(draft),listingText=JSON.stringify(listing)
  const index={kind:'local review only',posting,destination,resume,sourceSHA256:digest(draftText),
    visibleTextSHA256:digest(prompts),completeForm:false,approval:false,submission:false,ownerId:null,
    workspaceJobId:null,savedRevision:null,selectedLocation:null,
    questions:draft.questions.map((q,i)=>({prompt:q.prompt,index:i,required:true,selection:null,
      providerControl:null,ownerConfirmedHere:false,visibleOptions:options[i]}))}
  const indexText=JSON.stringify(index)
  const file=new Blob([JSON.stringify({kind:'ascend.private-packet.v1',draft,index,listing,prompts,
    draftText,indexText,listingText,resumeBase64:pdf.toString('base64')})])
  const pin=digest(JSON.stringify([draftText,indexText,listingText,prompts,pdf].map(digest)))
  const initial=basePin||pin
  const recipient=digest(JSON.stringify(['recipient.v1',initial,email]))
  const introPdf=Buffer.from('%PDF-fictional-'+id+'-revised-intro')
  const introHash=digest(introPdf)
  const intro={pdf:introHash,bytes:introPdf.length,source:digest(JSON.stringify(['ascend.intro.v1',next?.source,introHash,introPdf.length]))}
  const trainingPdf=Buffer.from('%PDF-fictional-'+id+'-training-demo')
  const trainingHash=digest(trainingPdf)
  const training={pdf:trainingHash,bytes:trainingPdf.length,source:digest(JSON.stringify(['ascend.training.v1',intro.source,trainingHash,trainingPdf.length]))}
  const reader=source('signed-materials.mjs')
    .replace(/const training=\{[^}]+\}/,'const training='+JSON.stringify(training))
    .replace(/const trainingSpans=.*\n/,'const trainingSpans=[[0,0,10]]\n')
    .replace(/const intro=\{[^}]+\}/,'const intro='+JSON.stringify(intro))
    .replace(/const spans=.*\n/,'const spans=[[0,0,10]]\n')
    .replace(/const pin='[^']+'/, "const pin='"+initial+"'")
    .replace(/const recipient='[^']+'/, "const recipient='"+recipient+"'")
    .replace(/const replacement=\{[^}]+\}/,'const replacement='+JSON.stringify(next||{source:'',pdf:'',bytes:0}))
  const store=source('signed-materials-store.mjs')
    .replace('./signed-materials.mjs',moduleURL(reader))
    .replace('./private-us-defaults.mjs',new URL('private-us-defaults.mjs',import.meta.url).href)
  const {privateMaterials}=await import(moduleURL(store))
  return {file,privateMaterials,pin,intro,introPdf,training,trainingPdf,meta:{source:pin,pdf:resume.sha256,bytes:pdf.length}}
}
test('encrypted owner consent survives new packet pins without rewriting prior drafts or approvals',async t=>{
  const keys=new Map(),rows=new Map()
  const previous=globalThis.indexedDB
  t.after(()=>{globalThis.indexedDB=previous})
  globalThis.indexedDB={open(){
    const req={result:{close(){},transaction(){
      const tx={objectStore:()=>({get(id){
        const request={result:keys.get(id)}
        queueMicrotask(()=>{request.onsuccess();tx.oncomplete()})
        return request
      },add(value,id){assert.equal(value.extractable,false);keys.set(id,value)}})}
      return tx
    }}}
    queueMicrotask(()=>req.onsuccess())
    return req
  }}
  const a=await fixture('one',false),b=await fixture('two',true),c=await fixture('three',false)
  let lost=false,wrongOwner=false,writes=0
  const run=(fixture,action,change,owner='first')=>{
    const config={base:'https://example.invalid',key:'mock'}
    const session={user:{id:owner,email},access_token:'mock',expires_at:Date.now()/1000+300}
    const request=async(url,opts)=>{
      const {pathname,searchParams:q}=new URL(url)
      assert.equal(pathname,'/rest/v1/career_records')
      const body=opts.body?JSON.parse(opts.body):null
      const filter=q.get('record_key')
      const key=n=>owner+'|'+n
      if(opts.method!=='POST')assert.equal(q.get('owner_id'),'eq.'+owner)
      let results
      if(opts.method==='GET'){
        const names=filter.startsWith('eq.')?[filter.slice(3)]:filter.slice(4,-1).split(',')
        results=names.map(n=>rows.get(key(n))).filter(Boolean)
        if(wrongOwner)results=results.map(r=>({...r,owner_id:'wrong'}))
      }else{
        for(const item of Array.isArray(body)?body:[body]){
          const encrypted=JSON.parse(item.payload)
          assert.deepEqual(Object.keys(encrypted).sort(),['ciphertext','iv'])
          assert.equal(Buffer.from(encrypted.iv,'base64').length,12)
          assert.match(encrypted.ciphertext,/^[a-zA-Z0-9+/]+=*$/)
        }
        writes++
        if(opts.method==='POST'){
          results=body.map(r=>({...r,owner_id:owner,revision:1}))
          for(const r of results)assert(!rows.has(key(r.record_key)))
        }else{
          assert.equal(opts.method,'PATCH')
          const old=rows.get(key(filter.slice(3)))
          assert.equal(q.get('revision'),'eq.'+old.revision)
          results=[{...old,...body}]
        }
        for(const r of results)rows.set(key(r.record_key),r)
        if(lost){lost=false;throw Error('interrupted')}
      }
      return Response.json(results)
    }
    return fixture.privateMaterials(config,session,()=>true,action,change,request)
  }
  const initial=await run(a,'import',a.file)
  assert.deepEqual(initial.state.answers.slice(0,2),['',''])
  const values={workUS:'No',sponsorUS:'Yes'}
  const answers=[values.workUS,values.sponsorUS,...initial.state.answers.slice(2)]
  const approved=await run(a,'approve',{revision:1,answers,checks:[true,true,true],opened:true})
  assert.deepEqual((await run(a,'readDefaults')).values,blankDefaults())
  const save={revision:0,values,consent:true}
  await assert.rejects(run(a,'saveDefaults',{...save,consent:false}))
  assert.equal((await run(a,'saveDefaults',save)).revision,1)
  assert.deepEqual((await run(a,'read')).state,approved.state)
  assert.deepEqual((await run(b,'readDefaults',null,'other')).values,blankDefaults())
  const second=await run(b,'import',b.file)
  assert.deepEqual(second.state.answers.slice(0,2),[values.sponsorUS,values.workUS])
  assert.equal(second.state.approval,null)
  const before=writes
  await assert.rejects(run(a,'saveDefaults',save))
  wrongOwner=true;await assert.rejects(run(a,'readDefaults'));wrongOwner=false
  assert.equal(writes,before)
  const edit={revision:1,values:{...values,workUS:''},consent:true}
  lost=true;await assert.rejects(run(b,'saveDefaults',edit))
  assert.deepEqual(await run(a,'readDefaults'),{values:edit.values,revision:2})
  assert.deepEqual((await run(b,'import',b.file)).state,second.state)
  await run(a,'saveDefaults',{revision:2,values:blankDefaults(),consent:false})
  assert.deepEqual((await run(c,'import',c.file)).state.answers.slice(0,2),['',''])
  assert.deepEqual((await run(a,'read')).state,approved.state)
  const first=await fixture('another',false)
  const next=await fixture('another',false,true)
  const upgrade=await fixture('another',false,true,first.pin,next.meta)
  const former=await run(first,'import',first.file)
  const edits=['','',...former.state.answers.slice(2)]
  edits[0]=values.workUS
  edits[1]=values.sponsorUS
  edits[2]='Owner edits after the initial draft'
  await run(first,'save',{answers:edits,revision:1})
  await run(first,'approve',{answers:edits,revision:2,opened:true,checks:[true,true,true]})
  const original=await run(first,'read')
  const change={file:upgrade.file,source:first.pin,revision:3}
  const initialWrites=writes
  await assert.rejects(run(upgrade,'replaceResume',{...change,revision:2}))
  await assert.rejects(run(upgrade,'replaceResume',{...change,file:first.file}))
  await assert.rejects(run(upgrade,'replaceResume',{...change,file:b.file}))
  // Even a separately pinned package must match the intended recipient and
  // cannot silently change another contact field.
  for(const contact of [{email:'another@example.invalid'},{name:'Other Person'}]){
    const candidate=await fixture('another',false,true,null,null,contact)
    const wrong=await fixture('another',false,true,first.pin,candidate.meta,contact)
    await assert.rejects(run(wrong,'replaceResume',{...change,file:wrong.file}))
  }
  assert.equal(writes,initialWrites)
  const upgraded=await run(upgrade,'replaceResume',change)
  assert.deepEqual(upgraded.state,{answers:edits,revision:1,approval:null,parentRevision:3})
  assert.equal(original.packet.draft.contact.email,'prior@example.invalid')
  assert.equal(upgraded.packet.draft.contact.email,email)
  assert.equal((await run(upgrade,'read')).packet.draft.contact.email,email)
  assert.equal(upgraded.packet.source,next.pin)
  assert.equal(upgraded.packet.draft.resume.sha256,next.meta.pdf)
  assert.deepEqual((await run(first,'read')).state,original.state)
  assert.deepEqual((await run(upgrade,'read')).state,upgraded.state)
  await assert.rejects(run(upgrade,'replaceResume',change))
  const review={answers:edits,revision:1,opened:true,checks:[true,true,true]}
  await assert.rejects(run(upgrade,'approve',{...review,source:first.pin}))
  await assert.rejects(run(upgrade,'approve',{...review,source:next.pin,opened:false}))
  assert.equal(writes,initialWrites+1)
  const updated=await run(upgrade,'approve',{...review,source:next.pin})
  assert.notEqual(updated.state.approval.digest,original.state.approval.digest)
  assert.deepEqual((await run(upgrade,'read')).state,updated.state)
  await run(upgrade,'saveDefaults',{revision:3,values,consent:true})
  assert.deepEqual((await run(upgrade,'read')).state,updated.state)
  await run(first,'clear',{answers:edits,revision:3})
  const newer=edits.with(2,'New original text').with(3,'Different original answer')
  await run(first,'save',{revision:4,answers:newer})
  const checkpoint=writes
  const mismatch=await run(upgrade,'read')
  assert.deepEqual(mismatch.conflict,{revision:5,answers:newer})
  assert.equal(mismatch.state.approval,null)
  assert.equal(writes,checkpoint)
  const reconcile={source:next.pin,revision:2,parentRevision:5,choices:['same','same','original','revised']}
  await assert.rejects(run(upgrade,'reconcile',{...reconcile,parentRevision:4}))
  await assert.rejects(run(upgrade,'reconcile',{...reconcile,revision:1}))
  await assert.rejects(run(upgrade,'reconcile',{...reconcile,choices:['same','same','','revised']}))
  await assert.rejects(run(upgrade,'save',{source:next.pin,revision:2,answers:edits}))
  assert.equal(writes,checkpoint)
  const combined=await run(upgrade,'reconcile',reconcile)
  assert.equal(combined.state.approval,null)
  assert.deepEqual(combined.state.beforeMerge,edits)
  assert.deepEqual(combined.state.answers,edits.with(2,newer[2]))
  assert.deepEqual((await run(first,'read')).state.answers,newer)
  assert.deepEqual((await run(upgrade,'read')).state,combined.state)

  // The next PDF must inherit the reconciled answers without carrying an approval.
  const revisedPDF=new Blob([upgrade.introPdf])
  const request={source:next.pin,revision:combined.state.revision,file:revisedPDF}
  const task=(args={})=>run(upgrade,'replaceIntro',{...request,...args})
  const count=writes
  for(const incorrect of [{source:first.pin},{revision:request.revision-1},{file:first.file},{file:new Blob([Buffer.alloc(revisedPDF.size)])}]){
    await assert.rejects(task(incorrect))
  }
  assert.equal(writes,count)
  const existing=new Map(rows)
  await run(upgrade,'approve',{...request,answers:combined.state.answers,opened:true,checks:[true,true,true]})
  await assert.rejects(task({revision:request.revision+1}))
  rows.clear();for(const [k,v] of existing)rows.set(k,v)
  const saved=await task()
  assert.equal(saved.state.revision,request.revision+1)
  assert.equal(saved.state.approval,null)
  assert.equal(saved.packet.source,upgrade.intro.source)
  assert.deepEqual(Buffer.from(saved.packet.bytes),upgrade.introPdf)
  assert.deepEqual(saved.packet.draft.contact,combined.packet.draft.contact)
  assert.deepEqual(saved.state.answers,combined.state.answers)
  assert.deepEqual(saved.state.beforeMerge,combined.state.beforeMerge)
  assert.equal([...rows].filter(([k,v])=>existing.get(k)!==v).length,1)
  assert.deepEqual((await run(upgrade,'read')).state,saved.state)
  await assert.rejects(task())
  const reviewNew={answers:saved.state.answers,source:saved.packet.source,revision:saved.state.revision,opened:true,checks:[true,true,true]}
  await assert.rejects(run(upgrade,'approve',{...reviewNew,source:next.pin}))
  await assert.rejects(run(upgrade,'approve',{...reviewNew,opened:false}))
  const approvedNew=await run(upgrade,'approve',reviewNew)
  assert.equal(approvedNew.state.approval.digest,digest(JSON.stringify(['ascend.materials-only.v1','first',saved.packet.source,reviewNew.revision+1,reviewNew.answers])))
  assert.deepEqual((await run(upgrade,'read')).state,approvedNew.state)
  const beforeTraining=new Map(rows)
  const trainingRequest={file:new Blob([upgrade.trainingPdf]),source:upgrade.intro.source,
    revision:approvedNew.state.revision,answers:approvedNew.state.answers,confirmReplace:true}
  const replaceTraining=(opts={})=>run(upgrade,'replaceTraining',{...trainingRequest,...opts})
  const beforeWrites=writes
  for(const bad of [{revision:trainingRequest.revision-1},{source:next.pin},{confirmReplace:false},
      {answers:edits},{file:revisedPDF},{file:new Blob([Buffer.alloc(upgrade.trainingPdf.length)])}]){
    await assert.rejects(replaceTraining(bad))
  }
  assert.equal(writes,beforeWrites)
  assert.deepEqual((await run(upgrade,'read')).state,approvedNew.state)
  const trained=await replaceTraining()
  assert.equal(writes,beforeWrites+1)
  assert.equal([...rows].filter(([k,v])=>beforeTraining.get(k)!==v).length,1)
  assert.equal(trained.state.approval,null)
  assert.equal(trained.state.revision,trainingRequest.revision+1)
  assert.equal(trained.packet.source,upgrade.training.source)
  assert.deepEqual(Buffer.from(trained.packet.bytes),upgrade.trainingPdf)
  assert.deepEqual(trained.packet.draft.contact,approvedNew.packet.draft.contact)
  assert.deepEqual(trained.state.answers,approvedNew.state.answers)
  assert.deepEqual(trained.state.beforeMerge,approvedNew.state.beforeMerge)
  assert.deepEqual((await run(upgrade,'read')).state,trained.state)
  await assert.rejects(replaceTraining())
  const approveTraining={...reviewNew,revision:trained.state.revision,source:trained.packet.source}
  for(const bad of [{opened:false},{source:upgrade.intro.source},{checks:[true,false,true]}])
    await assert.rejects(run(upgrade,'approve',{...approveTraining,...bad}))
  const confirmed=await run(upgrade,'approve',approveTraining)
  assert.equal(confirmed.state.approval.digest,digest(JSON.stringify(['ascend.materials-only.v1','first',trained.packet.source,trained.state.revision+1,trained.state.answers])))
  assert.deepEqual((await run(upgrade,'read')).state,confirmed.state)
  assert.deepEqual(Buffer.from((await run(upgrade,'read')).packet.bytes),upgrade.trainingPdf)
  rows.clear();for(const [k,v] of beforeTraining)rows.set(k,v)
  const beforeLost=writes
  lost=true
  await assert.rejects(replaceTraining())
  assert.deepEqual((await run(upgrade,'read')).state,trained.state)
  await assert.rejects(replaceTraining())
  assert.equal(writes,beforeLost+1)
  console.log('PASS training PDF, changed answers, stale, refusal, one update, approval reset, fresh checks, lost reply and no retry')

  rows.clear();for(const [k,v] of existing)rows.set(k,v)
  lost=true
  const attempts=writes
  await assert.rejects(task())
  const reopened=await run(upgrade,'read')
  assert.deepEqual(reopened.state,saved.state)
  assert.equal(writes,attempts+1)
  await assert.rejects(task())
  assert.equal(writes,attempts+1)
  console.log('PASS encrypted intro, stale and approved denial, private answers and contact, single-row update, saved checks reset, fresh source, lost response and no second write')
  const rec=[...rows.values()].find(r=>r.record_key.startsWith('v:materials1:defaults:'))
  const r={key:rec.record_key,data:{}}
  await assert.rejects(records(configForTest(),{},[r],()=>assert.fail()))
  function configForTest(){return {base:'https://example.invalid',key:'mock'}}
  assert.throws(()=>localRecords(null,[r]))
  rec.payload='{}'
  await assert.rejects(run(a,'readDefaults'))
  assert.deepEqual((await run(b,'read')).state,second.state)
})
