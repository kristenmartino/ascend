import test from 'node:test'
import assert from 'node:assert/strict'
import {chat} from './application-chat.mjs'
const request='Compare the selected projects with alternatives in my profile. Rank them for this role and explain what to keep, replace or remove. Discuss first.'
const job={title:'Payments manager',company:'Example',descriptionKind:'full',resume:'ALEX EXAMPLE\nPROJECTS\n• Built Atlas for payments testing.',coverLetter:'I test billing software.',
  description:'Introduction. '+ 'Work with colleagues. '.repeat(500)+'Test payments regularly. '+ 'Team culture. '.repeat(300)+'Remote in Vermont.'}
const opts={request,job,questions:[],turns:[{request:'Consider testing',feedback:'Compare testing work',changes:[]}],signal:new AbortController().signal,progress(){}}
const mock=prompt=>({create:async()=>({destroy(){},prompt})})
const row={id:'P1',evidence:'Built Atlas for payments testing.',requirement:'Test payments regularly.'}
test('oversized project comparison retries with relevant excerpts and identifies reduced scope',async()=>{
  const calls=[]
  const model=mock(async body=>{
    calls.push(JSON.parse(body))
    if(calls.length===1)throw new DOMException('Large','QuotaExceededError')
    return JSON.stringify({ranking:[row]})
  })
  const out=await chat({...opts,model})
  assert.equal(calls.length,2)
  assert.equal(calls[0].posting,job.description)
  assert(calls[1].posting.length<3500)
  assert.match(calls[1].posting,/Introduction.*Test payments regularly.*Vermont/s)
  assert.match(JSON.stringify(calls[1].previous),/Compare testing work/)
  assert.match(out.feedback,/AI ranked projects using posting excerpts/)
  assert.match(out.feedback,/“Test payments regularly.”/)
  assert.deepEqual(out.changes,[])
})
test('project chat explains fallback and never proposes edits for invalid or unavailable rankings',async()=>{
  for(const [model,re] of [[undefined,/unavailable/],[mock(()=>{throw Error()}),/could not complete/],
    [mock(()=>null),/capacity/],[mock(()=>JSON.stringify({ranking:[row,row]})),/more than once/],...[[],[{...row,requirement:'Nonexistent requirement'}]].map(ranking=>[mock(()=>JSON.stringify({ranking})),/failed checks/])]){
    const out=await chat({...opts,model})
    assert.match(out.feedback,re)
    assert.match(out.feedback,/Ranked locally/)
    assert.deepEqual(out.changes,[])
  }
  assert.match((await chat({...opts,job:{...job,description:''}})).feedback,/No posting text/)
})

test('a real posting excerpt cannot validate invented, unrelated or contradicted project evidence',async()=>{
  for(const reason of ['Atlas generated $50 million in revenue.','Atlas built a regional weather dashboard.','Atlas never tested payments.','Built Atlas for payments testing. Revenue doubled.']){
    for(const change of [{reason},{evidence:reason}]){
      const model=mock(()=>JSON.stringify({ranking:[{...row,...change}]}))
      const out=await chat({...opts,model})
      assert.match(out.feedback,/Ranked locally/)
      assert(!out.feedback.includes(reason))
    }
  }
})

test('ranking alone cannot justify keeping an unrelated project',async()=>{
  const evidence='Built Atlas to identify rare orchids.'
  const model=mock(()=>JSON.stringify({ranking:[{...row,evidence}]}))
  const out=await chat({...opts,job:{...job,resume:job.resume.replace(row.evidence,evidence)},model})
  assert.match(out.feedback,/Deprioritize/)
  assert.doesNotMatch(out.feedback,/Keep/)
})

test('matching outer quotes are formatting, invented text inside them still fails verification',async()=>{
  for(const [requirement,ok] of [['"Test payments regularly."',true],['“Test payments regularly.”',true],['“Test payments daily.”',false]]){
    const model=mock(()=>JSON.stringify({ranking:[{...row,requirement}]}))
    const out=await chat({...opts,model})
    assert.equal(out.feedback.includes('AI ranked projects'),ok)
    if(ok)assert.match(out.feedback,/Posting excerpt — “Test payments regularly.”/)
  }
})
