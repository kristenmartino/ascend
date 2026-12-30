import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {graphMailbox} from '../mail/graph.mjs'
import {envelope} from '../mail/vault.mjs'
import {delegated} from '../mail/delegated.mjs'
import {timeline} from '../mail/timeline.mjs'
import {service,callback,inspectMail} from '../mail/service.mjs'
import {archiveRows} from '../archive.mjs'
import {joinCareer} from '../career.mjs'
import {weekCount} from '../workflow.mjs'
const owner='owner',mailbox='applicant@example.invalid',tenant='directory',user='account'
const config={owner,tenant,mailbox,clientId:'app',redirectUri:callback,key:randomBytes(32).toString('base64url')}
const now=Date.now(),date=t=>new Date(t).toISOString(),day=date(now-3600000).slice(0,10)
const job={id:'test',company:'Blue Orchard',title:'Data Analyst',status:'Applied',appliedOn:day,reqId:'R123'}
const profile={id:user,mail:mailbox}
const address=address=>({emailAddress:{address}})
const message=(id,bodyPreview,offset=10)=>({id,isDraft:false,toRecipients:[address(mailbox)],from:address('jobs@blue.invalid'),
 receivedDateTime:date(now-offset),subject:'Blue Orchard • Data Analyst',bodyPreview})
const receipt=message('receipt','We have received your application',50)
const reply=message('response','We decided to move forward with other candidates')
const request=async(url,opts)=>{
 assert.equal(opts.redirect,'error');assert.equal(opts.method,'GET')
 assert.ok(url.startsWith('https://graph.microsoft.com/v1.0/me'))
 return Response.json(url.includes('/messages?')?{value:[reply,receipt,receipt]}:profile)
}
const reader=()=>graphMailbox({token:'sample',mailbox,owner,user,request})
const hub=jobs=>joinCareer([],jobs,{},day)
test('owner-scoped encrypted cache rejects alteration, owner or tenant swap',()=>{
 const box=envelope(config),row={cache:'sensitive',user},blob=box.seal(row)
 assert.ok(!blob.includes(row.cache));assert.deepEqual(box.open(blob),row)
 assert.throws(()=>box.open(blob.slice(0,29)+'!'+blob.slice(30)))
 for(const changes of [{tenant:'other'},{mailbox:'other'},{owner:'other'},{clientId:'other'}])
   assert.throws(()=>envelope({...config,...changes}).open(blob))
})
test('Graph rejects other accounts, failures, redirected pagination and incomplete reads',async()=>{
 const args={mailbox,owner,user,token:'mock'}
 await assert.rejects(graphMailbox({...args,user:'other',request}),/identity/)
 await assert.rejects(graphMailbox({...args,request:async()=>new Response(null,{status:401})}),/sign_in_required/)
 for(const suffix of ['https://else.invalid/','https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?more=1']){
  const mail=await graphMailbox({...args,request:async u=>Response.json(u.includes('/messages?')?{value:[], '@odata.nextLink':suffix}:profile)})
  await assert.rejects(mail.read({since:now-1000,until:now}),/pagination|narrow_window/)
 }
})
test('connect, callback, restart, silent refresh, private history and disconnect',async()=>{
 const box=envelope(config)
 let state,nonce,blob,refreshes=0,rev=0
 const deps={
  authorize:async(_,auth)=>{assert.equal(auth,'Bearer session');return async()=>hub([job])},
  transaction:async(_,fn)=>{const rec=blob?box.open(blob):{};const out=await fn(rec);blob=box.seal(rec);return out},
  provider:()=>{
    const account={tenantId:tenant,localAccountId:user,homeAccountId:'home'}
    const result={account,idTokenClaims:{tid:tenant,nonce},accessToken:'synthetic',scopes:['User.Read','Mail.Read']}
    const cache={serialize:()=>String(++rev),deserialize:v=>assert.equal(v,String(rev)),getAccountByHomeId:async()=>account}
    const app={getTokenCache:()=>cache,
      getAuthCodeUrl:async opts=>{
        assert.equal(opts.responseMode,'form_post');assert.equal(opts.codeChallengeMethod,'S256')
        assert.deepEqual(opts.scopes,['User.Read','Mail.Read','offline_access'])
        state=opts.state;nonce=opts.nonce
        return 'https://login.microsoftonline.com/directory/oauth2/v2.0/authorize?response_mode=form_post'
      },
      acquireTokenByCode:async opts=>{assert.equal(opts.nonce,nonce);return result},
      acquireTokenSilent:async opts=>{if(opts.forceRefresh)refreshes++;return result}}
    return delegated({config,app,request})
  }
 }
 const start={method:'POST',body:{action:'connect'},headers:{origin:new URL(callback).origin,
    'sec-fetch-site':'same-origin','content-type':'application/json',authorization:'Bearer session'}}
 const call=action=>service({...start,body:{action}},config,deps)
 await assert.rejects(service({...start,headers:{...start.headers,origin:'https://other.invalid'}},config,deps))
 const begin=await call('connect')
 assert.match(begin.cookie,/HttpOnly; SameSite=None/)
 const key='__Host-ascend-mail',cookie=begin.cookie.split(';')[0].split('=')[1]
 const finish={method:'POST',headers:{origin:'https://login.microsoftonline.com','content-type':'application/x-www-form-urlencoded'},
  body:{state,code:'code'},cookies:{[key]:cookie}}
 await assert.rejects(service({...finish,cookies:{[key]:'a'.repeat(43)}},config,deps))
 assert.equal((await service(finish,config,deps)).finished,true)
 await assert.rejects(service(finish,config,deps))
 const one=await call('check'),two=await call('check')
 assert.equal(refreshes,1)
 assert.deepEqual(one.data.notes,two.data.notes)
 assert.doesNotMatch(JSON.stringify(one),/synthetic|cache|received your application|candidates|jobs@/)
 assert.equal(one.data.notes['n:mail:a:test'].events.length,2)
 assert.equal((await call('disconnect')).data.connected,false)
 assert.deepEqual(box.open(blob),{})
 await assert.rejects(call('check'),/sign_in_required/)
})
test('private projection preserves credit and roles, ignores duplicates and isolates response history',async()=>{
 const jobs=[job],prior=JSON.stringify(jobs),record={},workspace=hub(jobs)
 await inspectMail({config,hub:workspace,reader:await reader(),record,now})
 const reopened={...workspace,owner,get:key=>record.notes[key]}
 const [row]=archiveRows(reopened)
 assert.deepEqual(timeline(reopened,row).map(x=>x.label),['Possible match · Application confirmation','Possible match · Rejection'])
 assert.deepEqual(timeline({...reopened,owner:'other'},row),[])
 assert.equal(JSON.stringify(jobs),prior)
 assert.equal(weekCount(jobs,day),1)
 assert.equal(archiveRows(reopened).length,1)
})
test('no attribution for conflicting postings, duplicates, drafts, other recipients, codes or excluded senders',async()=>{
 for(const [jobs,changes,senders] of [
  [[job,{...job,id:'another'}],{}],[[{...job,appliedOn:null,status:'Saved'}],{}],
  [[job],{toRecipients:[]}],[[job],{isDraft:true}],[[job],{sender:address('spoof@example.invalid')}],
  [[job],{subject:receipt.subject+' verification code'}],[[job],{subject:receipt.subject+' Req #987'}],
  [[job],{receivedDateTime:date(now-86400000*3)}],[[job],{},{'a:test':['other@blue.invalid']}]
 ]){
  const record={}
  await inspectMail({config:{...config,senders},hub:hub(jobs),reader:{owner,mailbox,read:async()=>[{...receipt,...changes}]},record,now})
  assert.deepEqual(record.notes,{})
 }
})
test('a second scan keeps unresolved matches and does not repeat credit or expose the message',async()=>{
 const workspace=hub([job]),record={}
 const old={...receipt,receivedDateTime:date(now-86400000*2),subject:'Another Employer • Another Role'}
 const sender={owner,mailbox,read:async ({since})=>Date.parse(old.receivedDateTime)>=since?[old,old]:[]}
 for(let i=0;i<2;i++){
   await inspectMail({config,hub:workspace,record,reader:sender,now:now+i})
   assert.equal(record.review,1)
   assert.doesNotMatch(JSON.stringify(record),/Another Employer|received your application/)
   assert.deepEqual(record.notes,{})
 }
})
test('interview and assessment are separate events and the archive stays read-only',async()=>{
 const record={},workspace=hub([job]),mail=await reader()
 await inspectMail({config,hub:workspace,record,now,reader:{...mail,read:async()=>[
   message('a','We would like to schedule an interview.',2),message('b','Please complete an assessment.',5)]}})
 assert.deepEqual(record.notes['n:mail:a:test'].events.map(e=>e.kind),['assessment','interview'])
 assert.equal(job.status,'Applied')
})
test('changing a tracked date isolates one private note while unrelated matches continue',async()=>{
 const record={},original=hub([job])
 await inspectMail({config,hub:original,reader:await reader(),record,now})
 const before=structuredClone(record.notes)
 const workspace=hub([{...job,appliedOn:date(now-4*86400000).slice(0,10)},{...job,id:'other',company:'Spruce'}])
 const next={...receipt,id:'other-message',subject:'Spruce • Data Analyst'}
 await inspectMail({config,hub:workspace,reader:{owner,mailbox,read:async()=>[receipt,next]},record,now})
 assert.equal(record.changed,1)
 assert.deepEqual(record.notes['n:mail:a:test'],before['n:mail:a:test'])
 assert.equal(record.notes['n:mail:a:other'].events.length,1)
})
test('linking a private past application keeps the original email trail and blocks replay',async()=>{
 const past={key:'h:old',data:{company:job.company,title:job.title,applied:day,source:'Demo',portal:'Submitted',recordId:job.id}}
 const record={},original=joinCareer([past],[],{},day)
 await inspectMail({config,hub:original,reader:await reader(),record,now})
 const linked=joinCareer([past],[{...job,source:'Demo'}],{},day)
 await inspectMail({config,hub:linked,reader:await reader(),record,now})
 assert.deepEqual(Object.keys(record.notes),['n:mail:h:old'])
 const view={...linked,owner,get:k=>record.notes[k]??linked.get(k)}
 assert.equal(timeline(view,archiveRows(view)[0]).length,2)
})
