import test from 'node:test'
import assert from 'node:assert/strict'
import {refreshPeople,readMessages,previewRecords,joinCareer,insights,planContact,nextRefresh,networkLink,reason} from './career.mjs'
import {localRecords,records} from './career-store.mjs'
import {createDay} from './planner-engine.mjs'

const me='https://www.linkedin.com/in/example-owner'
const a='https://www.linkedin.com/in/example-a'
const b='https://www.linkedin.com/in/example-b'
const csv='Notes:\n\nFirst Name,Last Name,Company,Position,Email Address,URL,Connected On\nA,Example,INC,Manager,person@example.invalid,'+a+',2 Jan 2025\nB,Example,LLC,Analyst,,'+b+',9 Jan 2026\nC,Example,INC,Manager,,,'
const header='CONVERSATION ID,SENDER PROFILE URL,RECIPIENT PROFILE URLS,DATE,CONTENT,ATTACHMENTS\n'
const line=(id,from,to,text='')=>[id,from,to,'2026-01-02 11:01:01 UTC',text,'private-file'].join(',')+'\n'
const raw=header+line(1,me,a,'"Hello,\n""example"""')+line(1,a,me,'<b>plain text</b>')+line(2,b,me)+
  line(3,b,me,'skip')+line(3,me,a,'skip')+line(4,a,me,'skip')+line(4,me,'"'+a+','+b+'"','skip')+
  line(5,me,a,'skip')+line(5,me,'','skip')+line(6,me,me+'-unknown','skip')
test('one-to-one text, counts, blank bodies and strict exclusions',()=>{
  const msgs=readMessages(raw,me,true,csv)
  const r=refreshPeople(csv,[],true,msgs)
  assert.equal(r.messagesMatched,3)
  assert.equal(r.rows.length,2)
  assert.equal(r.skipped,1)
  const m=r.rows[0].data.messages
  assert.deepEqual(m.map(x=>x.direction),['Sent','Received'])
  assert.equal(m[0].text,'Hello,\n"example"')
  assert.equal(m[1].text,'<b>plain text</b>')
  assert.equal(r.rows[1].data.messages[0].text,undefined)
  assert.doesNotMatch(JSON.stringify(r),/private-file|skip"/)
  assert.equal(networkLink('https://linkedin.com.example.org/in/trick'),'')
  assert.throws(()=>readMessages(raw,'',true,csv))
  assert.throws(()=>readMessages(raw,me+'-wrong',true,csv))
})
test('reject suspected credential text but preserve public post references',()=>{
  const text='https://www.linkedin.com/posts/example-activity-1234567890123456789-X'
  const input=header+line(1,me,a,'verification code: example')+line(1,me,a,text)
  const r=refreshPeople(csv,[],false,readMessages(input,me,true,csv))
  assert.equal(r.withheld,1)
  assert.equal(r.rows[0].data.messages[1].text,text)
  assert.ok(!JSON.stringify(r).includes('verification code'))
})
test('metadata upgrade and replay preserve ratings, logs, notes, email, drafts and follow-ups',()=>{
  const initial=refreshPeople(csv,[],true,readMessages(raw,me,false,csv)).rows
  const fields={follow:'2026-03-01',strength:'Warm contact',notes:'My note',logs:[{type:'Reply'}],draft:'Some text',verified:true}
  Object.assign(initial[0].data,fields)
  initial[0].rev=3
  assert.equal(initial[0].data.messages[0].text,undefined)
  const m=readMessages(raw,me,true,csv),r=refreshPeople(csv,initial,false,m)
  assert.equal(r.updates.length,1)
  const [x]=r.updates
  assert.equal(x.rev,3)
  for(const [k,v] of Object.entries(fields))assert.deepEqual(x.data[k],v)
  assert.equal(x.data.email,'person@example.invalid')
  assert.equal(x.data.messages.length,2)
  assert.ok(x.data.messages[0].text)
  assert.equal(refreshPeople(csv,[x,initial[1]],true,m).updates.length,0)
  assert.equal(refreshPeople(csv.replace('Manager','Director'),[x,initial[1]]).updates[0].data.verified,false)
  assert.equal(nextRefresh('2026-12-15'),'2027-01-14')
})
test('history stays separate and unassessed results are not counted as losses',()=>{
  const file='Company,Title,Record ID,Applied Date,Outcome\nINC,Dev,abcdef,11/1/2026,Not assessed\nINC,Dev,abcdef,11/1/2026,Rejected'
  const archive=previewRecords(file,'h')
  assert.equal(archive.duplicates,1)
  assert.equal(previewRecords(file,'h',archive.rows).rows.length,0)
  const targets=previewRecords('Company\nInc\ninc','t')
  assert.equal(targets.rows.length,1)
  const jobs=[{id:'abc',company:' inc ',title:'Dev',appliedOn:'2026-11-02',status:'Interview'}]
  const people=refreshPeople(csv).rows
  const rows=[...archive.rows,...targets.rows,...people,{key:'n:a:abc',data:{reply:'2026-11-05'}}]
  people[0].data.logs=[{type:'Referral made',role:'a:abc',date:'2026-11-10'},{type:'Sent',date:'2026-11-05'},{type:'Reply',date:'2026-11-06'}]
  const hub=joinCareer(rows,jobs,{},'2026-12-15')
  assert.match(reason(hub.people[0]),/Target company/)
  assert.ok(hub.roles.every(x=>x.repeat))
  const m=insights(hub.roles,hub.people)
  assert.equal(m.submitted,2);assert.equal(m.assessed,0);assert.equal(m.known,1)
  assert.equal(m.interviews,1);assert.equal(m.referred,1);assert.equal(m.converted,1)
  assert.equal(m.replies,1);assert.equal(m.median,3)
  hub.roles[1].note.duplicate=true
  assert.equal(insights(hub.roles,hub.people).total,1)
  assert.equal(jobs.length,1)
})
test('adding a contact to a plan is explicit, hold-aware and records no time',async()=>{
  let row={data:createDay(),revision:2}
  const access=async(date,change)=>{
    if(change){assert.equal(change.expected,row.revision);row={data:change.data,revision:row.revision+1}}
    return row
  }
  const p={name:'Example',key:'p:ex',company:'Example',messages:[{text:'secret'}]}
  const add=()=>planContact(access,p,'2026-12-16','2026-12-15',15)
  row.data.holdChoice='reserve'
  await assert.rejects(add,/all-day/)
  delete row.data.holdChoice
  assert.ok(Number.isInteger(await add()))
  assert.equal(row.data.items.at(-1).area,'research')
  assert.equal(row.data.items.at(-1).done,false)
  assert.ok(!JSON.stringify(row).includes('secret'))
  await assert.rejects(add,/already/)
})
test('private store validates owner, pagination, compare-and-set and owner-free inserts',async()=>{
  const auth={access_token:'test',user:{id:'member'}},cfg={base:'https://example.invalid',key:'test'}
  const item={owner_id:'member',record_key:'p:a',payload:'{}',revision:1}
  const answer=rows=>({ok:true,json:async()=>rows})
  const data=await records(cfg,auth,undefined,async url=>{
    const p=new URL(url).searchParams
    assert.equal(p.get('owner_id'),'eq.member')
    return answer(p.get('offset')==='0'?Array.from({length:500},(_,n)=>({...item,record_key:'p:'+n})):[item])
  })
  assert.equal(data.length,501)
  await assert.rejects(records(cfg,auth,undefined,async()=>answer([{...item,owner_id:'other'}])),/verify/)
  const update=[{key:'p:a',rev:1,data:{}}]
  await assert.rejects(records(cfg,auth,update,async (url,o)=>{
    assert.equal(o.method,'PATCH');assert.match(url,/revision=eq.1/);return answer([])
  }),/changed/)
  await records(cfg,auth,[{key:'p:a',data:{}}],async(url,o)=>{
    assert.equal(o.method,'POST');assert.ok(!o.body.includes('owner_id'));return answer([item])
  })
  const storage={getItem(){return this.value},setItem(k,v){this.value=v}}
  localRecords(storage,[{key:'p:a',data:{}}])
  assert.throws(()=>localRecords(storage,[{key:'p:a',data:{}}]),/changed/)
})
test('archive joins private evidence by exact ID, preserves repeats and skips drafts',async()=>{
  const {archiveRows,findSubmissions}=await import('./archive.mjs')
  const csv='Application Date,Company Name,Job Title,Job Url,Resume Name,Question And Answers\n"7/15/24, 9:04 PM",Example,BI,http://www.linkedin.com/jobs/view/33,test.pdf,"Why?:SQL: Reports | Where?:New York"'
  const imported=previewRecords(csv,'h').rows
  assert.equal(imported[0].data.applied,'2024-07-15')
  assert.equal(previewRecords(csv,'h',imported).duplicates,1)
  const base={company:'Example',title:'BI',applied:'2024-07-15',source:'RocketJob',portal:'Submitted'}
  const records=[...imported,{key:'h:1',data:{...base,recordId:'a'}},{key:'h:2',data:{...base,recordId:'b'}},
    {key:'h:3',data:{...base,portal:'Not submitted'}},{key:'n:submission:a:a',data:{responseText:'One response'}}]
  const jobs=[{...base,id:'a',status:'Applied',appliedOn:base.applied,answers:'Draft note'}]
  const rows=archiveRows(joinCareer(records,jobs,{},'2026-12-15'))
  assert.equal(rows.length,3)
  assert.equal(findSubmissions(rows,'','With answers').length,2)
  assert.equal(findSubmissions(rows,'sql: reports','','LinkedIn')[0].recorded,'Why?:SQL: Reports | Where?:New York')
  assert.equal(findSubmissions(rows,'one response')[0].key,'a:a')
  assert.equal(findSubmissions(rows,'Draft note').length,0)
  assert.equal(findSubmissions(rows,'','Unavailable').length,1)
})

test('one submitted pair keeps both private trails whichever side arrived first',async()=>{
  const {archiveRows,findSubmissions}=await import('./archive.mjs')
  const {orderRows,applications}=await import('./table-order.mjs')
  const job={company:'Example',title:'Analyst',id:'R1',source:'RocketJob',appliedOn:'2026-05-03',status:'Applied',
    versions:[{number:1,submittedAt:'2026-05-03',reportedResponses:'Manually submitted',resume:'Saved résumé'}]}
  const history={key:'h:old',data:{company:'Example',title:'Analyst',recordId:'R1',source:' rocketjob ',applied:'2026-05-03',
    portal:'Submitted',outcome:'Rejected',family:'Data',responseText:'Exported reply',resumeName:'example.pdf'}}
  const entries=[history,{key:'n:h:old',data:{notes:'Import note',follow:'2026-05-10',reply:'2026-05-05',interview:true}},
    {key:'n:reported:h:old',data:{text:'Before linkage'}},{key:'n:submission:h:old',data:{letterText:'Prior letter',responseText:'Recovered history'}},
    {key:'n:submission:a:R1',data:{resumeText:'Tracker résumé',responseText:'Recovered tracker'}},
    {key:'n:reported:a:R1',data:{text:'After linkage'}},{key:'n:a:R1',data:{notes:'Tracker note'}},
    {key:'p:1',data:{name:'Alex',company:'Example',logs:[{role:'h:old',type:'Referral made',date:'2026-05-03'}]}}]
  const original=structuredClone({job,entries})
  const join=(records,jobs)=>joinCareer(records,jobs,{},'2026-05-15')
  assert.equal(archiveRows(join(entries,[]))[0].reported,'Before linkage')
  assert.equal(archiveRows(join([],[job]))[0].reported,'Manually submitted')
  for(const records of [entries,entries.slice().reverse()]){
    const hub=join(records,[job]),[x]=hub.roles
    assert.equal(hub.roles.length,1)
    assert.equal(hub.byRole.get('h:old'),hub.byRole.get('a:R1'))
    assert.equal(hub.people[0].roles.length,1)
    assert.equal(x.job,job)
    assert.equal(x.label,'Rejected')
    assert.equal(x.note.notes,'Tracker note')
    assert.equal(x.historyNote.notes,'Import note')
    assert.ok(x.referred&&!x.due&&!x.repeat) // rejected applications have no open reminder
    assert.equal(x.follow,'2026-05-10')
    const selected=hub.roles.filter(r=>r.family==='Data'&&r.applied.startsWith('2026-05')&&r.source==='RocketJob')
    const m=insights(selected,hub.people)
    assert.deepEqual([m.total,m.submitted,m.matched,m.known,m.interviews,m.referred,m.converted,m.archive,m.assessed,m.median],[1,1,1,1,1,1,1,1,1,2])
    assert.equal(orderRows(selected,'-Applied',applications)[0].key,x.key)
    const rows=archiveRows(hub)
    assert.equal(rows.length,1)
    for(const token of ['before linkage','after linkage','manually submitted','exported reply','prior letter','tracker résumé','example.pdf','recovered tracker','recovered history']){
      assert.equal(findSubmissions(rows,token,'With answers','RocketJob')[0]?.key,'a:R1',token)
    }
    assert.equal(findSubmissions(rows,'Before linkage','Recorded').length,1)
    assert.equal(findSubmissions(rows,'','Captured').length,0)
    assert.equal(rows[0].answers,'')
    assert.equal(rows[0].job,job)
  }
  assert.deepEqual({job,entries},original)
  const other=join([],[job])
  assert.equal(other.roles[0].history,undefined)
  assert.equal(findSubmissions(archiveRows(other),'before linkage').length,0)
})

test('repeat attempts and source collisions stay separate. Conflicting IDs are reviewable',async()=>{
  const {archiveRows}=await import('./archive.mjs')
  const {orderRows,applications}=await import('./table-order.mjs')
  const job={id:'id1',company:'One',title:'Analyst',source:'RocketJob',status:'Applied',appliedOn:'2026-04-10'}
  const hist=(key,extra={})=>({key:'h:'+key,data:{company:'One',title:'Analyst',recordId:'id1',applied:'2026-04-10',source:'RocketJob',portal:'Submitted',...extra}})
  const join=(rows,live=job)=>joinCareer(rows,[live],{},'2026-05-15')
  const regular=join([hist(1),hist(2,{recordId:'id2',applied:'2026-04-12'}),hist(3,{source:'Example',applied:'2026-04-11'})])
  assert.deepEqual(orderRows(regular.roles,'-Applied',applications).map(x=>x.key),['h:2','h:3','a:id1'])
  assert.deepEqual(archiveRows(regular).map(x=>x.key),['h:2','h:3','a:id1'])
  assert.equal(insights(regular.roles,[]).submitted,3)
  assert.ok(regular.roles.every(r=>r.repeat&&!r.linkConflict))
  for(const records of [[hist(1),hist(2)],[hist(1,{title:'Manager'})],[hist(1,{applied:'2026-04-13'})]]){
    const hub=join(records)
    assert.equal(hub.roles.length,records.length+1)
    assert.ok(hub.roles.every(r=>r.linkConflict&&r.repeat))
    assert.equal(archiveRows(hub).length,hub.roles.length)
  }
  for(const extra of [{source:'Other'},{recordId:''},{recordId:'ID1'}])assert.equal(join([hist(1,extra)]).roles.length,2)
  assert.equal(join([hist(1,{source:'Direct'})],{...job,source:''}).roles.length,2)
  const partial=join([hist(1),hist(2,{recordId:'draft',portal:'Not submitted'})],{...job,status:'Approved',appliedOn:''})
  assert.equal(partial.roles.length,3)
  assert.equal(insights(partial.roles,[]).submitted,1)
  assert.equal(archiveRows(partial).length,1)
})

test('distinct submission references survive import and replay without stealing an old response',async()=>{
  const {archiveRows,findSubmissions}=await import('./archive.mjs')
  const file='Company,Title,Record ID,Submission ID,Applied Date,Status\nExample,Analyst,posting,first,4/2/2026,Submitted\nExample,Analyst,posting,second,5/2/2026,Submitted'
  const records=previewRecords(file,'h').rows
  assert.equal(records.length,2)
  assert.equal(previewRecords(file,'h',records).duplicates,2)
  records.push({key:'n:reported:h:first',data:{text:'Original submission only'}})
  const job={id:'posting',status:'Applied',source:'RocketJob',company:'Example',title:'Analyst',appliedOn:'2026-05-02'}
  const hub=joinCareer(records,[job],{},'2026-05-15')
  assert.ok(hub.roles.every(x=>x.linkConflict))
  assert.deepEqual(findSubmissions(archiveRows(hub),'original submission').map(x=>x.key),['h:first'])
})

test('confirmed fields stay distinct from private copies and linked follow-ups stay actionable',async()=>{
  const {archiveRows,findSubmissions}=await import('./archive.mjs')
  const job={id:'J',status:'Applied',source:'Example',company:'Example',title:'Analyst',appliedOn:'2026-05-02',
    versions:[{submittedAt:'2026-05-02',dispatch:{state:'confirmed'},responses:[{question:'Tool',answer:'SQL'}]}]}
  const records=[{key:'h:ref',data:{recordId:'J',source:'Example',applied:job.appliedOn,portal:'Submitted',outcome:'Not assessed',responseText:'Recovered copy'}},
    {key:'n:h:ref',data:{duplicate:true,follow:'2026-05-03'}},{key:'n:reported:h:ref',data:{text:'Manual copy'}}]
  const hub=joinCareer(records,[job],{},'2026-05-15')
  assert.ok(hub.roles[0].due)
  assert.equal(insights(hub.roles,[]).submitted,1)
  const rows=archiveRows(hub)
  assert.equal(rows[0].answers,'Tool\nSQL')
  assert.equal(rows[0].recorded,'Recovered copy')
  assert.equal(rows[0].reported,'Manual copy')
  for(const category of ['Captured','Recovered','Recorded'])assert.equal(findSubmissions(rows,'',category).length,1)
})

test('the shared archive attributes the exact submitted version independently of reusable answers and private notes',async()=>{
  const {archiveRows,findSubmissions}=await import('./archive.mjs')
  const actor='helper@example.org',reviewer='applicant@example.org',date='2026-04-05'
  const receipt={state:'confirmed',by:actor,email:'contact@example.org',answerCount:1}
  const version={submittedAt:date,submittedBy:actor,approvedBy:reviewer,dispatch:receipt,number:2,
    responses:[{question:'Your experience?',answer:'SQL\nTwo projects'}]}
  const job={id:'x',company:'Example',title:'Analyst',status:'Applied',appliedOn:date,submittedBy:actor,
    updatedBy:reviewer,answers:'Later answer',versions:[{number:1},version,{number:3,by:reviewer}]}
  const view=(row,notes=[])=>archiveRows(joinCareer(notes,[structuredClone(row)],{},date))[0]
  const a=view(job),b=view(job,[{key:'n:reported:a:x',data:{text:'My private copy'}}])
  for(const row of [a,b]){
    assert.equal(row.appliedBy,actor)
    assert.equal(row.answers,'Your experience?\nSQL\nTwo projects')
    assert.equal(row.sharedReport,'')
    assert.equal(findSubmissions([row],actor).length,1)
    assert.equal(findSubmissions([row],'Later answer').length,0)
  }
  assert.equal(a.privateReport,'')
  assert.equal(b.privateReport,'My private copy')
  assert.equal(findSubmissions([a],'My private copy').length,0)
  const conflict=view({...job,versions:[{...version,submittedBy:reviewer}]})
  assert.equal(conflict.appliedBy,'')
  assert.equal(conflict.actorConflict,true)
  const manual=view({...job,versions:[{...version,dispatch:{state:'recorded',by:reviewer},reportedResponses:'Manual copy'}]})
  assert.equal(manual.appliedBy,actor)
  assert.equal(manual.sharedReport,'Manual copy')
  assert.equal(manual.answers,'')
  const ext=view({...job,versions:[],externalSubmission:{appliedBy:'Applicant',recordedBy:actor,reportedResponses:'Shared'}})
  assert.equal(ext.appliedBy,'Applicant')
  assert.equal(ext.recordedBy,actor)
  assert.equal(ext.sharedReport,'Shared')
  const missing=view({...job,versions:[],externalSubmission:{recordedBy:actor}})
  assert.equal(missing.appliedBy,'')
  assert.equal(missing.availability,'Unavailable')
  const partial=view({...job,versions:[{...version,responses:[]}]})
  assert.equal(partial.availability,'Unavailable')
  assert.equal(partial.incomplete,true)
})

test('a received decision keeps its recorder separate from the sender on the submitted version',async()=>{
  const {archiveRows,findSubmissions}=await import('./archive.mjs')
  const at='2026-01-12T12:00:00Z',day='2026-01-12'
  const dispatch={id:'run',version:2,state:'recorded',reason:'received',decisionId:'decision',decidedAt:at}
  function view(sender,recorder,change={}){
    const version={number:2,submittedAt:at,submittedBy:sender,approvedBy:'Reviewer',
      dispatch:{...dispatch,by:sender,decidedBy:recorder,...change}}
    const job={id:'one',title:'Analyst',company:'Example',status:'Applied',appliedOn:day,updatedBy:'Editor',
      submittedAt:at,submittedBy:sender,dispatch:{...dispatch,decidedBy:'Other'},
      versions:[version,{number:3,answers:'New draft'}]}
    return archiveRows(joinCareer([],[job],{},day))[0]
  }
  for(const [sender,recorder] of [['Sender','Recorder'],['Sender','Sender'],['Sender',''],['','Recorder'],['','']]){
    const row=view(sender,recorder)
    assert.equal(row.appliedBy,sender)
    assert.equal(row.recordedBy,recorder)
    assert.equal(row.actorConflict,false)
    assert.equal(row.answers,'')
    assert.equal(row.receipt,null)
    assert.equal(row.receivedDecision,true)
    if(recorder)assert.equal(findSubmissions([row],recorder).length,1)
  }
  for(const change of [{version:1},{decisionId:''},{decidedAt:'earlier'},{decidedBy:'  '}]){
    assert.equal(view('Sender','Recorder',change).recordedBy,'')
  }
  const confirmed=view('Sender','Recorder',{state:'confirmed'})
  assert.equal(confirmed.recordedBy,'')
  assert.equal(confirmed.appliedBy,'Sender')
  const manual=view('Sender','Recorder',{reason:'questions',by:'Helper'})
  assert.equal(manual.recordedBy,'Sender')
  assert.equal(manual.appliedBy,'Sender')
})
