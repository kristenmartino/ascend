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
