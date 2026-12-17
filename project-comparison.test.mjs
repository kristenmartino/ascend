import test from 'node:test'
import assert from 'node:assert/strict'
import {checkAttribution} from './project-comparison.mjs'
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
  assert.equal(calls[1].previous,'Consider testing')
  assert.doesNotMatch(JSON.stringify(calls[1]),/Compare testing work/)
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

const profile={contact:'ALEX EXAMPLE',jobs:[],skills:[],items:['River','Forest','Grove','Beacon'].map(name=>({job:'EMP-INDEPENDENT',text:'Built '+name+' for payments testing.'}))}
const review={...opts,profile,request:'What evidence is in the application?',turns:[]}
const answer=feedback=>mock(()=>JSON.stringify({feedback}))
test('free-form review corrects mixed lists, false line references and profile projects beyond the shortlist',async()=>{
  for(const claim of ['The application highlights Atlas and Beacon.','Your résumé lists Beacon (R2).','Beacon appears in the cover letter.','Beacon is included in your drafts.']){
    const out=await chat({...review,model:answer('Testing is relevant. '+claim)})
    assert(!out.feedback.includes(claim))
    assert.match(out.feedback,/Testing is relevant/)
    assert.match(out.feedback,/Beacon.*profile.*not found in either current draft/i)
    assert.deepEqual(out.changes,[])
  }
})
test('distinguishes letter-only projects, exact names and current versus historical evidence after a retry',async()=>{
  const role={...job,coverLetter:'Dear team,\nI built Beacon for testing.',versions:[{number:1,resume:'ALEX EXAMPLE\nPROJECTS\n• Built Summit for payments testing.'}]}
  let first=true
  const model=mock(body=>{
    if(first){first=false;return null}
    if(JSON.parse(body).source)return 'Summit and Beacon are mentioned.'
    return JSON.stringify({feedback:'Your resume includes Beacon and Summit. Consider adding Grove. Beaconry is a separate topic.'})
  })
  const out=await chat({...review,job:role,model})
  assert(out.sectioned)
  assert.doesNotMatch(out.feedback,/resume includes/i)
  assert.match(out.feedback,/Beacon.*cover letter/i)
  assert.match(out.feedback,/Summit.*earlier/i)
  assert.match(out.feedback,/Consider adding Grove/)
  assert.match(out.feedback,/Beaconry is a separate topic/)
})
test('specific posting facts use only a verified passage, while mixed fit questions retain both documents',async()=>{
  const role={...job,description:job.description+' The rollout region is Vermont.'}
  const out=await chat({...review,job:role,request:'Which region is the rollout in?',model:answer('Your résumé includes Beacon.')})
  assert.match(out.feedback,/The rollout region is Vermont\./)
  assert.doesNotMatch(out.feedback,/Beacon|Atlas/)
  const mixed=await chat({...review,job:role,request:'Which region is the rollout in and does my cover letter address it?',model:mock(body=>{
    const input=JSON.parse(body)
    assert(input.current.some(r=>r.id.startsWith('L')))
    assert(input.current.some(r=>r.id.startsWith('R')))
    return '{"feedback":"Check your letter."}'
  })})
  assert.equal(mixed.feedback,'Check your letter.')
})

test('review preserves correct evidence, scopes edit reasons and respects profile identity',async()=>{
  const feedback='Your résumé lists Atlas. It also includes Beacon.'
  const out=await chat({...review,request:'Revise my cover letter',model:mock(body=>{
    const letter=JSON.parse(body).current.find(r=>r.id.startsWith('L'))
    return JSON.stringify({feedback,changes:[{id:letter.id,after:'I test billing systems.',why:'Your résumé lists Beacon.'}]})
  })})
  assert.match(out.feedback,/Your résumé lists Atlas\./)
  assert.doesNotMatch(out.feedback,/also includes Beacon/)
  assert.equal(out.changes.length,1)
  assert.doesNotMatch(out.changes[0].why,/lists Beacon/)
  const other=await chat({...review,profile:{...profile,contact:'OTHER'},model:mock(body=>{
    assert.doesNotMatch(body,/Beacon/)
    return '{"feedback":"Your résumé lists Atlas."}'
  })})
  assert.equal(other.feedback,'Your résumé lists Atlas.')
})

test('preserves recommendations, verified historical references and common words without legitimizing false claims',async()=>{
  const role={...job,versions:[{number:1,resume:'ALEX EXAMPLE\nPROJECTS\n• Built Orion for API testing.'}]}
  const expanded={...profile,items:[...profile.items,{job:'EMP-INDEPENDENT',text:'Built Forecast to predict revenue.'}]}
  for(const feedback of ['Consider adding Beacon to your résumé because it shows forecasting work.',
    'An earlier draft included Orion, which matched API testing better.',
    'Your résumé shows forecast accuracy work.']){
    const out=await chat({...review,job:role,profile:expanded,model:answer(feedback)})
    assert(out.feedback.includes(feedback),feedback)
  }
  for(const feedback of ['Your current résumé shows Orion.','Your résumé lists Forecast.',
    'Your résumé includes Beacon, so consider adding Atlas.','An earlier draft included Beacon.']){
    const out=await chat({...review,job:role,profile:expanded,model:answer(feedback)})
    assert(!out.feedback.includes(feedback),feedback)
  }
})

test('project citations belong to individual claims and advice cannot mask a later assertion',async()=>{
  const role={...job,resume:'ALEX EXAMPLE\nPROJECTS\n• Built Atlas for payments.\n• Built Bloom for testing.'}
  const check=async feedback=>(await chat({...review,job:role,model:answer(feedback)})).feedback
  const correct='Your résumé lists Atlas (R2) and Bloom (R3).'
  assert.equal(await check(correct),correct)
  for(const claim of ['Your résumé lists Atlas (R3) and Bloom (R2).',
    'Your résumé lists Atlas (R2) and Bloom (R2).','Your résumé lists Atlas (R2, R3).']){
    assert(!(await check(claim)).includes(claim))
  }
  for(const join of [' and ', ', but ', '; ']){
    const result=await check('Consider adding Beacon because it shows testing'+join+'your résumé lists Grove.')
    assert.match(result,/Consider adding Beacon because it shows testing/)
    assert.doesNotMatch(result,/lists Grove/)
  }
})

test('distinguishes a revenue forecast from a project called Forecast',async()=>{
  const expanded={...profile,items:[...profile.items,{job:'EMP-INDEPENDENT',text:'Built Forecast to predict revenue.'}]}
  const fact='Your application includes a forecast of quarterly revenue.'
  for(const claim of ['Your résumé lists Forecast.','Your cover letter mentions forecast.','Your résumé includes Forecast for billing.']){
    const out=await chat({...review,profile:expanded,model:answer(fact+' '+claim)})
    assert(out.feedback.includes(fact),out.feedback)
    assert(!out.feedback.includes(claim),out.feedback)
    assert.equal(out.changes.length,0)
  }
})

test('common-noun filtering preserves full titles and independently checks later references',()=>{
  const project=name=>({name,key:name.toLowerCase(),ids:[],source:'profile'})
  const source=[project('Forecast')]
  const prose='Your résumé includes a forecast of revenue.'
  assert.equal(checkAttribution(prose,source),prose)
  for(const claim of ['Your résumé includes a Forecast of revenue.',
    'Your résumé includes a forecast of revenue and lists Forecast (R3).',
    'Your résumé includes a forecast of revenue and mentions forecast.']){
    assert(!checkAttribution(claim,source).includes(claim),claim)
  }
  assert(!checkAttribution(prose,[project('Forecast of Revenue')]).includes(prose))
})
