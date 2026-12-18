import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {archiveRows} from '../archive.mjs'
import {joinCareer} from '../career.mjs'
import {records} from '../career-store.mjs'
import {submissionHold,submissionsPaused} from '../submission-pause.mjs'
import {manualModel,connectManual,checkManual,refreshManual,verifiedLink} from './manual.mjs'
import {portal,readRows} from './reader/parse.mjs'

const base='https://fictional.wd5.myworkdayjobs.com'
const home=base+'/Careers/userHome'
const link=home+'?Job_Application_ID=APP001&sig=private-copy'
const email='ava@example.test'
const start='2026-12-18T10:00:00.000Z'
const later='2026-12-18T10:15:00.000Z'
const setup={email,requisition:'R123',link,confirmed:true}
const page='Fictional\n'+email+'\nMy Applications\nRequisition ID\tApplication Status\nR123\tIn Review'
const tasks='\nRequisition ID\tTask\tDue Date\nR123\tComplete assessment\t12/25/2026'
const check=(hub,row,text=page,time=start)=>checkManual(hub,row,{text,confirmed:true},time)
const role={company:'Fictional',title:'Analyst',ref:'APP001',applied:'2026-12-10',source:'RocketJob',
  portal:'Submitted',url:base+'/en-US/Careers/job/Boston/A_R123',outcome:'Not assessed'}
const entry={key:'h:attempt1',data:role,rev:1}
function context(saved=[],rows=[entry],jobs=[],owner='member-a') {
  const hub={...joinCareer([...rows,...saved],jobs,{},'2026-12-18'),manualWorkday:true,ready:true,owner}
  return [hub,archiveRows(hub)[0]]
}
function connected() {
  const [hub,row]=context()
  return {...connectManual(hub,row,setup).change,rev:1}
}
const savedCheck=()=>({...check(...context([connected()]),page+tasks).change,rev:2})

test('manual controls are off without an explicit build flag and a signed-in owner',()=>{
  const [hub,row]=context()
  for (const blocked of [{ready:false},{manualWorkday:false},{owner:''},{owner:'preview'}]) {
    assert.equal(manualModel({...hub,...blocked},row),null)
    assert.throws(()=>connectManual({...hub,...blocked},row,setup))
  }
  assert.equal(manualModel(hub,{...row,linkConflict:true}),null)
  assert.equal(manualModel(hub,{...row,applied:''}),null)
  assert.throws(()=>connectManual(hub,row,{...setup,confirmed:false}))
  const [unverified,x]=context([],[{...entry,data:{...role,portal:'Unverified'}}])
  assert.equal(manualModel(unverified,x),null)
  assert.equal(submissionHold,true)
  for(const member of ['one','two'])assert.equal(submissionsPaused({member,automatedSubmissionsPaused:false}),true)
})
test('an original confirmed version locks its email and requisition independently from a newer draft',()=>{
  const job={id:'A1',...role,appliedOn:role.applied,submittedAt:start,status:'Applied',versions:[
    {submittedAt:start,reqId:'R123',dispatch:{state:'confirmed',email}}, {reqId:'R987'}]}
  const [hub,row]=context([],[],[job])
  const model=manualModel(hub,row)
  assert.equal(model.email,email)
  assert.equal(model.requisition,'R123')
  for(const override of [{email:'other@example.test'},{requisition:'R999'}])
    assert.throws(()=>connectManual(hub,row,{...setup,...override}))
  assert.ok(connectManual(hub,row,setup).change)
  assert.equal(manualModel(...context([],[],[{...job,dispatch:{state:'uncertain'}}])),null)
})
test('the confirmation link is transient and the private record contains neither URLs nor the application query',()=>{
  const [hub,row]=context()
  const {url,change}=connectManual(hub,row,setup)
  assert.equal(url,link)
  assert.equal(change.key,'v:workday1:h:attempt1')
  assert.equal(change.rev,0)
  assert.doesNotMatch(JSON.stringify(change),/https?:|private-copy|Job_Application_ID|sig=/)
  assert.equal(manualModel(...context([connected()])).home,home)
  assert.equal(manualModel(hub,row).requisition,'')
  assert.equal(verifiedLink(home,link),link)
  assert.equal(change.data.applicationRef,'APP001')
  assert.throws(()=>verifiedLink(home,link.replace('APP001','APP002'),change.data.applicationRef))
  assert.equal(verifiedLink(home,link.replace('private-copy','new'),change.data.applicationRef),link.replace('private-copy','new'))
  assert.equal(change.data.checkedAt,'')
  assert.equal(change.data.status,'')
  assert.throws(()=>connectManual(hub,row,{...setup,requisition:'APP001'}))
})
test('a different tenant, site, unverified host, redirected destination or invalid account cannot be opened',()=>{
  const [hub,row]=context()
  for (const bad of [link.replace('fictional','other'),link.replace('/Careers/','/Other/'),link.replace('https:','http:'),
    link.replace('.com/','.com.example/'),link.replace('fictional','a@fictional'),link+'&Job_Application_ID=other',
    link+'&redirect=https://other.example',link.replace('/userHome','/job/123'),link+'#next',link.replace('wd5','wd6')]){
    assert.throws(()=>connectManual(hub,row,{...setup,link:bad}))
    assert.throws(()=>verifiedLink(home,bad))
  }
  for (const bad of ['a@b','x@example.test,other@example.test','https://x@y.test'])
    assert.throws(()=>connectManual(hub,row,{...setup,email:bad}))
  const missing=context([],[{...entry,data:{...role,url:''}}])
  assert.ok(connectManual(...missing,setup).change)
  assert.throws(()=>connectManual(...missing,{...setup,link:link.replace('fictional','other')}))
})
test('a second employer with a different portal, same requisition and different status columns is isolated',()=>{
  const second={key:'h:attempt2',rev:1,data:{...role,company:'North',url:'https://north.wd1.myworkdayjobs.com/External/job/X'}}
  const records=[entry,second], [hub]=context([connected()],records)
  const row=archiveRows(hub).find(x=>x.key===second.key)
  const {change}=connectManual(hub,row,{...setup,link:'https://north.wd1.myworkdayjobs.com/en-US/External/userHome'})
  const [both]=context([connected(),{...change,rev:1}],records)
  const other=archiveRows(both).find(x=>x.key===second.key)
  const result=check(both,other,'North\n'+email+'\nMy Applications\nInactive\nStatus\tJob Requisition ID\nClosed\tR123')
  assert.equal(result.preview.status,'Closed')
  assert.throws(()=>check(both,other,page))
  assert.equal(both.get(connected().key).status,'')
})
test('exact match, one history change per label, task deduplication and no update to submitted evidence',()=>{
  const before=structuredClone(entry)
  const [hub,row]=context([connected()])
  const result=check(hub,row,page+tasks+tasks)
  assert.equal(result.change.rev,1)
  assert.equal(result.preview.status,'In Review')
  assert.deepEqual(result.preview.tasks,[{kind:'Assessment',title:'Complete assessment',due:'2026-12-25'}])
  assert.equal(result.preview.history.length,1)
  assert.equal(hub.get(result.change.key).status,'')
  const again=check(...context([savedCheck()]),page+tasks,later)
  assert.equal(again.preview.history.length,1)
  assert.equal(again.preview.checkedAt,later)
  const updated=check(...context([savedCheck()]),page.replace('In Review','Pending employer review')+'\nNo tasks',later)
  assert.equal(updated.preview.history.length,2)
  assert.deepEqual(updated.preview.tasks,[])
  assert.deepEqual(entry,before)
  assert.equal(archiveRows(hub).length,1)
  assert.deepEqual(archiveRows(hub)[0],row)
})
test('an empty, ambiguous or same-title dashboard preserves the last result and marks it for review',()=>{
  const [hub,row]=context([savedCheck()])
  for(const text of [page.replace('R123','R1234'),page+'\nR123\tClosed',page+'\nR123\tIn Review',page.split('\n').slice(0,4).join('\n')]){
    const result=check(hub,row,text,later)
    assert.equal(result.preview.status,'In Review')
    assert.equal(result.preview.checkedAt,start)
    assert.ok(result.preview.needsRefresh)
    assert.equal(result.preview.tasks.length,1)
  }
  const expired=refreshManual(hub,row)
  assert.equal(expired.data.needsRefresh,true)
  assert.equal(expired.data.checkedAt,start)
  assert.equal(expired.data.status,'In Review')
  const missingTasks=check(hub,row,page,later).preview
  assert.equal(missingTasks.tasksVerified,false)
  assert.equal(missingTasks.tasks.length,1)
})
test('mixed identities, raw links, misleading headings and missing confirmation stop before a change',()=>{
  const [hub,row]=context([connected()])
  for(const raw of [page.replace(email,'other@example.test'),page+'\nother@example.test',page.replace('Fictional','Other'),
    page.replace('Requisition ID','Application ID'),page.replace('In Review',link),page+tasks.replace('assessment','password'),
    page+tasks.replace('12/25/2026','02/31/2026'),page.replace('My Applications','Sign In')]){
    assert.throws(()=>check(hub,row,raw))
  }
  assert.throws(()=>checkManual(hub,row,{text:page,confirmed:false}))
})
test('stale, wrong-role, wrong-portal or malformed reader data never becomes a new observation',()=>{
  const packet={format:'ascend-workday-1',...portal(home),email,requisition:'R123',at:start,
    statuses:['Interview'],tasksVerified:true,tasks:[{title:'Schedule interview',due:''}]}
  const [hub,row]=context([connected()])
  const result=check(hub,row,JSON.stringify(packet))
  assert.equal(result.preview.tasks[0].kind,'Interview')
  assert.doesNotMatch(JSON.stringify(result.change),/https?:/)
  for(const bad of [{host:'unrelated'},{site:'Other'},{email:'other@example.test'},{requisition:'R124'},
    {statuses:[link]},{tasks:[{title:'Secret '+link,due:''}]},{at:later},{at:'2020-01-01T00:00:00.000Z'}]){
    assert.throws(()=>check(hub,row,JSON.stringify({...packet,...bad})))
  }
  assert.throws(()=>check(...context([savedCheck()]),JSON.stringify(packet),later))
})
test('invalid prior records and owner mismatches fail closed without rewriting a private save',()=>{
  const saved=savedCheck()
  for (const override of [{owner:'other-member'},{title:'Changed'},{site:'Other'},{host:'bad.test'},
    {tasks:[{title:link,due:''}]},{history:[]},{checkedAt:'invalid'},{locale:'../../'}]) {
    const args=context([{...saved,data:{...saved.data,...override}}])
    assert.ok(manualModel(...args).error)
    assert.throws(()=>check(...args,page,later))
  }
})
test('owner-scoped insert, stale revision and wrong owner responses use the existing private store',async()=>{
  const cfg={base:'https://ascend-test.invalid',key:'fixture'},auth={user:{id:'member-a'},access_token:'fixture'}
  const initial=connected()
  const result=await records(cfg,auth,[{...initial,rev:0}],async(url,opts)=>{
    assert.equal(opts.method,'POST')
    assert.equal(new URL(url).pathname,'/rest/v1/career_records')
    const [written]=JSON.parse(opts.body)
    assert.deepEqual(Object.keys(written).sort(),['payload','record_key'])
    assert.doesNotMatch(opts.body,/PRIVATE|Job_Application_ID|https:/)
    return {ok:true,json:async()=>[{...written,owner_id:'member-a',revision:1}]}
  })
  assert.deepEqual(result,[initial])
  const update=check(...context(result)).change
  await assert.rejects(records(cfg,auth,[update],async(url,opts)=>{
    assert.equal(opts.method,'PATCH')
    const params=new URL(url).searchParams
    assert.equal(params.get('owner_id'),'eq.member-a')
    assert.equal(params.get('revision'),'eq.1')
    return {ok:true,json:async()=>[]}
  }),/Another tab/)
  await assert.rejects(records(cfg,auth,[update],async()=>({ok:true,json:async()=>[
    {record_key:update.key,owner_id:'member-b',revision:2,payload:JSON.stringify(update.data)}]})),/verify/)
})
test('optional helper is click-only with no host grants, background worker or portal actions',()=>{
  const read=file=>readFileSync(new URL('./reader/'+file,import.meta.url),'utf8')
  const manifest=JSON.parse(read('manifest.json'))
  assert.deepEqual(manifest.permissions,['activeTab','scripting'])
  for(const name of ['host_permissions','background','content_scripts']) assert.equal(manifest[name],undefined)
  assert.doesNotMatch(read('visible.mjs')+read('parse.mjs')+read('popup.mjs'),/fetch\(|XMLHttpRequest|localStorage|sessionStorage|document\.cookie|\.click\(|\.submit\(/)
  assert.equal(readRows(page+tasks,'R456').tasks.length,0)
})

test('an owner change cannot redirect a pending save to the next signed-in account',async()=>{
  let requests=0
  await assert.rejects(records({base:'https://ascend-test.invalid',key:'mock'},
    {access_token:'fixture',user:{id:'member-b'}},[connected()],async()=>{requests++}),/Refresh/)
  assert.equal(requests,0)
})

test('a hidden, stale or untrusted task cannot become an outstanding item',()=>{
  const input=page+'\nJob Requisition ID\tTask Title\tStatus\tDue Date\nR123\tReview offer\tCompleted\t2026-12-19\nR456\tSchedule interview\tOpen\t2026-12-18'
  assert.deepEqual(readRows(input,'R123').tasks,[])
  const packet={format:'ascend-workday-1',...portal(home),email,requisition:'R123',at:start,
    statuses:['Interview'],tasksVerified:true,tasks:Array(2).fill({title:'Schedule interview',due:''})}
  assert.throws(()=>check(...context([connected()]),JSON.stringify(packet)))
  assert.throws(()=>verifiedLink(home,link+'&job_application_id=other'))
})

const branded={...role,company:'The Cigna Group',source:'Ascend',portal:'Application Received',
  reqId:'99000001',url:'https://jobs.thecignagroup.com/us/en/job/CIGNUS99000001EXTERNALENUS/Test-Analyst'}
const cignaHome='https://cigna.wd5.myworkdayjobs.com/cignacareers/userHome'
const login=cignaHome.replace('/userHome','/login')+'?Job_Application_ID=TEST-APP'
const brandedSetup={...setup,requisition:'99000001',link:login}
const brandedContext=(data=branded,saved=[])=>context(saved,[{...entry,data}])

test('a branded Cigna posting pins the requisition and preserves the application-specific login only for opening',()=>{
  const initial=brandedContext()
  const model=manualModel(...initial)
  assert.equal(model?.requisition,'99000001')
  assert.equal(model.home,'')
  const {url,change}=connectManual(...initial,brandedSetup)
  assert.equal(url,login)
  assert.equal(change.data.applicationRef,'TEST-APP')
  assert.doesNotMatch(JSON.stringify(change),/https?:|login|Job_Application_ID/)
  for(const applicationRef of [null,branded.reqId]){
    const invalid={...change,rev:1,data:{...change.data,applicationRef}}
    assert.ok(manualModel(...brandedContext(branded,[invalid])).error)
  }
  const loaded=brandedContext(branded,[{...change,rev:1}])
  const {record}=manualModel(...loaded)
  assert.equal(record.home,cignaHome)
  assert.equal(verifiedLink(record.home,login,record.applicationRef),login)
  assert.throws(()=>verifiedLink(record.home,login+'X',record.applicationRef))
  const checked=check(...loaded,'The Cigna Group\n'+email+'\nMy Applications\nJob Title\tJob Req ID\tApplication Status\nAnalyst\t99000001\tApplication Received\nNo tasks')
  const refreshed=manualModel(...brandedContext(branded,[{...checked.change,rev:2}]))
  assert.equal(refreshed.record.status,'Application Received')
  assert.equal(refreshed.record.tasksVerified,true)
  assert.equal(refreshed.record.history.length,1)
})
test('Cigna mapping rejects misleading posting URLs, conflicting evidence and unrelated login links',()=>{
  for(const url of [branded.url.replace('.com/','.com.example/'),branded.url.replace('https:','http:'),
    branded.url.replace('EXTERNALENUS','INTERNALENUS'),branded.url.replace('jobs.','other.')])
    assert.equal(manualModel(...brandedContext({...branded,url})),null)
  assert.equal(manualModel(...brandedContext({...branded,company:'Unrelated'})),null)
  assert.equal(manualModel(...brandedContext({...branded,reqId:'99000002'})).record,null)
  assert.throws(()=>connectManual(...brandedContext({...branded,reqId:'99000002'}),brandedSetup))
  for(const bad of [login.replace('wd5','wd1'),login.replace('cignacareers','Other'),login.replace('cigna.','other.'),
    login.split('?')[0],login+'&redirect=other',login+'&Job_Application_ID=second',login.replace('TEST-APP',''),
    login.replace('TEST-APP','99000001'),login.replace('login','apply'),cignaHome])
    assert.throws(()=>connectManual(...brandedContext(),{...brandedSetup,link:bad}))
  assert.throws(()=>connectManual(...brandedContext(),{...brandedSetup,requisition:'99000002'}))
  assert.throws(()=>connectManual(...context(),{...setup,link:login}))
  assert.throws(()=>verifiedLink(home,link.replace('/userHome','/login')))
})

const cignaTable='Job Title\tJob Req\tMy Application Status\tDate Submitted\tAction\n'+
  'Test Analyst\t99000001\tApplication Received\tDecember 10, 2026\t'
const cignaText='The Cigna Group Careers\n'+email+'\nMy Tasks\nYou have no tasks.\nMy Applications\n'+cignaTable

test('Cigna column labels preserve the exact status and require one distinct requisition column',()=>{
  assert.deepEqual(readRows(cignaTable,branded.reqId).statuses,['Application Received'])
  assert.deepEqual(readRows(cignaTable,'9900000').statuses,[])
  for(const heading of ['Job Req ID\tJob Req','Application ID','Job Request'])
    assert.throws(()=>readRows(cignaTable.replace('Job Req',heading),branded.reqId),/headings/)
})

test('only an explicit empty task message verifies zero and never overrides a conflicting open task',()=>{
  const empty='\nYou have no tasks.'
  assert.deepEqual(readRows(page+empty,'R123'),{statuses:['In Review'],tasks:[],tasksVerified:true})
  for(const hint of ['You have no tasks due today.','If you have no tasks.','You have no tasks. Check back soon.'])
    assert.equal(readRows(page+'\n'+hint,'R123').tasksVerified,false)
  assert.throws(()=>readRows(page+tasks+empty,'R123'),/task list/)
})

test('unaltered Cigna headings and an empty final Action cell survive private review and reload',()=>{
  const setup=connectManual(...brandedContext(),brandedSetup)
  const connected=brandedContext(branded,[{...setup.change,rev:1}])
  const result=check(...connected,cignaText)
  const record=manualModel(...brandedContext(branded,[{...result.change,rev:2}])).record
  assert.equal(record.status,'Application Received')
  assert.equal(record.tasksVerified,true)
  assert.deepEqual(record.tasks,[])
  assert.equal(record.history.length,1)
  assert.throws(()=>check(...connected,cignaText.replace('The Cigna Group Careers','Other Careers')))
  assert.throws(()=>check(...connected,cignaText.replace(email,'other@example.test')))
  assert.throws(()=>check(...connected,cignaText.trimEnd()),/incomplete/)
  assert.equal(check(...connected,cignaText.replace('99000001','99000002')).preview.needsRefresh,true)
  assert.equal(check(...connected,cignaText+'\n'+cignaTable).preview.needsRefresh,true)
})

const imported=(company='2020 Companies',url='https://www.linkedin.com/jobs/view/123456')=>({
  ...role,company,url,ref:'archive-id',source:'RocketJob',portal:'Submitted'
})
const boardLink='https://2020companies.wd1.myworkdayjobs.com/External_Careers/login?Job_Application_ID=TEST009'
const boardSetup={...setup,link:boardLink}
test('an approved job board route needs an exact employer, tenant, site and original application details',()=>{
  const ctx=brandedContext(imported())
  const model=manualModel(...ctx)
  assert.equal(model?.home,'')
  assert.equal(model.requisition,'')
  for(const bad of [boardLink.replace('wd1','wd5'),boardLink.replace('2020companies','other'),
    boardLink.replace('External_Careers','Other'),boardLink.split('?')[0],boardLink.replace('login?','apply?'),
    boardLink+'&redirect=other',boardLink+'&Job_Application_ID=second',boardLink.replace('TEST009','R123'),
    boardLink.replace('login?Job_Application_ID=TEST009','userHome'),boardLink.replace('TEST009','')])
    assert.throws(()=>connectManual(...ctx,{...boardSetup,link:bad}))
  for(const override of [{email:''},{requisition:''},{confirmed:false}])
    assert.throws(()=>connectManual(...ctx,{...boardSetup,...override}))
  for (const bad of [{company:'2020 Companies Inc'},{url:'https://www.linkedin.com.example/jobs/view/123'},
    {portal:'Unverified'},{portal:'Draft'},{url:'https://other.wd1.myworkdayjobs.com/Careers/job/Example'}])
    assert.throws(()=>connectManual(...brandedContext({...imported(),...bad}),boardSetup))
  const {change,url}=connectManual(...ctx,boardSetup)
  assert.equal(url,boardLink)
  assert.doesNotMatch(JSON.stringify(change),/https?:|Job_Application_ID|linkedin/)
  assert.equal(change.data.status,'')
  const loaded=brandedContext(imported(),[{...change,rev:1}])
  const {record}=manualModel(...loaded)
  assert.equal(record.applicationRef,'TEST009')
  assert.equal(verifiedLink(record.home,boardLink,record.applicationRef),boardLink)
  assert.throws(()=>verifiedLink(record.home,boardLink+'X',record.applicationRef))
  assert.throws(()=>check(...loaded,page))
  assert.equal(check(...loaded,page.replace('Fictional','2020 Companies')).preview.status,'In Review')
})
test('a shared Workday recruiting host pins both the company directory and site through reload',()=>{
  const item=imported('Sysco')
  const login='https://wd5.myworkdaysite.com/recruiting/sysco/syscocareers/login?Job_Application_ID=EXAMPLE'
  const attach=link=>connectManual(...brandedContext(item),{...setup,link})
  for (const bad of [login.replace('sysco/','chewy/'),login.replace('wd5','wd1'),login.replace('syscocareers','External'),
    login.replace('/sysco/','/sysco/../'),login.replace('/sysco/','/sysco%2f'),login.replace('/recruiting/','/'),
    login.replace('myworkdaysite.com','myworkdaysite.com.example'),login+'&next=unexpected'])assert.throws(()=>attach(bad))
  const {change}=attach(login)
  const ctx=brandedContext(item,[{...change,rev:1}])
  const {record}=manualModel(...ctx)
  assert.equal(record.home,'https://wd5.myworkdaysite.com/recruiting/sysco/syscocareers/userHome')
  assert.equal(verifiedLink(record.home,login,record.applicationRef),login)
  assert.throws(()=>verifiedLink(record.home,login.replace('sysco/','chewy/'),record.applicationRef))
  assert.equal(check(...ctx,page.replace('Fictional','Sysco')).preview.status,'In Review')
  const packet={format:'ascend-workday-1',...portal(record.home),email,requisition:'R123',at:start,
    statuses:['Interview'],tasksVerified:true,tasks:[]}
  assert.equal(check(...ctx,JSON.stringify(packet)).preview.status,'Interview')
  assert.throws(()=>check(...ctx,JSON.stringify({...packet,site:'recruiting/chewy/External'})))
})
test('company careers pages and general portals remain specific to their verified sites',()=>{
  const item=imported('Asurion','https://careers.asurion.com/jobs/fictional')
  const specific='https://asurion.wd5.myworkdayjobs.com/AsurionCareers_US/login?Job_Application_ID=TEST010'
  assert.ok(connectManual(...brandedContext(item),{...setup,link:specific}).change)
  assert.throws(()=>connectManual(...brandedContext({...item,url:'https://careers.asurion.com.example/jobs/fictional'}),{...setup,link:specific}))
  const general=imported('GDIT')
  const home='https://gdit.wd5.myworkdayjobs.com/External_Career_Site/userHome'
  assert.ok(connectManual(...brandedContext(general),{...setup,link:home}).change)
  assert.throws(()=>connectManual(...brandedContext(general),{...setup,link:home.replace('gdit','other')}))
  assert.throws(()=>connectManual(...brandedContext(general),{...setup,link:home.replace('userHome','login?redirect=other')}))
})
test('a receipt cannot connect two records in the same filing account and site',()=>{
  const first=connectManual(...brandedContext(imported()),boardSetup)
  const prior={...first.change,key:'v:workday1:h:earlier',rev:1}
  const ctx=brandedContext(imported(),[prior])
  assert.throws(()=>connectManual(...ctx,boardSetup),/already connected/)
  assert.ok(connectManual(...ctx,{...boardSetup,email:'separate@example.test'}).change)
  assert.ok(connectManual(...ctx,{...boardSetup,link:boardLink+'X'}).change)
  const corrupted={...first.change,rev:1,data:{...first.change.data,site:'Other'}}
  assert.ok(manualModel(...brandedContext(imported(),[corrupted])).error)
  const other=brandedContext({...imported(),reqId:'Q123'})
  assert.equal(manualModel(...other).requisition,'Q123')
  assert.throws(()=>connectManual(...other,boardSetup))
})
test('a shared-host confirmation alone cannot claim a portal match or an application outcome',()=>{
  const item=imported('Chewy','https://www.simplyhired.com/job/example')
  const link='https://wd5.myworkdaysite.com/en-US/recruiting/chewy/External/login?Job_Application_ID=TEST011'
  const {change}=connectManual(...brandedContext(item),{...setup,link})
  const ctx=brandedContext(item,[{...change,rev:1}])
  const model=manualModel(...ctx)
  assert.equal(model.home,'https://wd5.myworkdaysite.com/en-US/recruiting/chewy/External/userHome')
  assert.equal(model.record.checkedAt,'')
  assert.equal(model.record.status,'')
  assert.equal(model.record.tasksVerified,false)
  assert.equal(check(...ctx,page.replace('Fictional','Chewy').replace('R123','R1234')).preview.needsRefresh,true)
  assert.throws(()=>connectManual(...brandedContext({...item,company:'Unlisted'}),{...setup,link}))
})

const centeneCompany='Centene / WellCare of Kentucky'
const centeneLink='https://centene.wd5.myworkdayjobs.com/en-US/Centene_External/userHome'
const centeneSource='https://jobs.centene.com/us/en/jobs/9900001/test-analyst/?utm_source=fixture'
const centeneRow={...imported(centeneCompany,centeneSource),portal:'Application · Submitted'}
const centeneForm={...setup,link:centeneLink,requisition:'9900001'}

test('Centene pins the public posting number and exact external portal for its archive label',()=>{
  const ctx=brandedContext(centeneRow)
  assert.equal(manualModel(...ctx)?.requisition,'9900001')
  for(const link of [centeneLink.replace('wd5','wd1'),centeneLink.replace('External','Internal'),centeneLink.replace('centene.','other.')])
    assert.throws(()=>connectManual(...ctx,{...centeneForm,link}))
  for(const override of [{reqId:'9900002'},{company:'Other / WellCare of Kentucky'},{portal:'Draft'},
    {url:centeneSource.replace('jobs.centene.com','jobs.centene.com.example')},
    {url:centeneSource.replace('9900001','unknown')},{url:centeneSource.replace('jobs/','other/')}])
    assert.throws(()=>connectManual(...brandedContext({...centeneRow,...override}),centeneForm),JSON.stringify(override))
  assert.throws(()=>connectManual(...ctx,{...centeneForm,requisition:'9900002'}))
  const {change}=connectManual(...ctx,centeneForm)
  const loaded=brandedContext(centeneRow,[{...change,rev:1}])
  const copy='Centene\n'+email+'\nMy Tasks\nYou have no tasks.\nMy Applications\nJob Title\tJob Req\tMy Application Status\tDate Submitted\tAction\nAnalyst\t9900001\tNot Selected\tDecember 10, 2026\t'
  const {preview}=check(...loaded,copy)
  assert.equal(preview.status,'Not Selected')
  assert.equal(preview.tasksVerified,true)
  assert.throws(()=>check(...loaded,copy.replace('Centene','Other')))
  assert.throws(()=>check(...loaded,copy.replace(email,'different@example.test')))
})
test('Centene board records permit a verified general home but cannot reuse a linked requisition in that account',()=>{
  const board=imported(centeneCompany)
  const {change}=connectManual(...brandedContext(centeneRow),centeneForm)
  const second=brandedContext(board,[{...change,key:'v:workday1:h:previous',rev:1}])
  assert.throws(()=>connectManual(...second,centeneForm),/already connected/)
  assert.ok(connectManual(...second,{...centeneForm,email:'separate@example.test'}).change)
  assert.ok(connectManual(...second,{...centeneForm,requisition:'9900002'}).change)
  assert.throws(()=>connectManual(...second,{...centeneForm,link:home}))
})
