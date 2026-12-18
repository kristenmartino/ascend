import test from 'node:test'
import assert from 'node:assert/strict'
import {answerIndex,collectAnswers,commonAnswer,restoreAnswers,withAnswers} from './answer-memory.mjs'
import {draftAnswers} from './answer-drafts.mjs'
import {askReview,passages,reviewInput,reviewMode,revise} from './review-ai.mjs'
import {screenStatus} from './screening.mjs'
const job={id:'1',company:'Northwind',title:'Analyst',url:'https://job-boards.greenhouse.io/example/jobs/1234',
  description:'Analyze sales with SQL. Contact hiring@example.org.',resume:'ALEX TAYLOR\nOrlando, FL | 202-555-0100 | alex@example.org\n\nEXPERIENCE\n• Built Power BI dashboards to reconcile sales.\n• Led SQL projects for retail teams.'}
const other={...job,id:'2',company:'Southwind',url:job.url+'5'}
const work={key:'a',label:'Are you authorized to work in the United States?',choices:['Yes','No'],kind:'combo'}
const pay={key:'b',label:'Desired salary',kind:'number',choices:[]}
const essay={key:'c',label:'Describe a Power BI project',kind:'textarea',choices:[],limit:120}
const choice={key:'d',label:'Gender',kind:'text',choices:[]}
const check={screen:true,at:Date.now(),digest:'a'.repeat(64),questions:[work,pay,essay],answers:['Yes','100000','I built reports.'],confirmed:true}
const blank={...check,answers:['','',''],confirmed:false}
const data={jobs:[job,other],goal:{min:10,max:20},other:'preserve'}
const save=(check,base=data)=>withAnswers(base,collectAnswers([{job,check}],answerIndex(base)))
const index=answerIndex(JSON.parse(JSON.stringify(save(check))))

test('save persists eligible fields only, separate from approvals and confirmation',()=>{
  const next=save({...check,questions:[...check.questions,choice,{...essay,blocked:true},pay],
    answers:[...check.answers,'private','blocked','invalid']})
  assert.equal(next.jobs,data.jobs)
  assert.equal(next.other,data.other)
  assert.equal(next.answerBook.length,3)
  assert.equal(data.answerBook,undefined)
  assert(!/private|blocked|invalid|digest|confirmed/.test(JSON.stringify(next.answerBook)))
  const restored=restoreAnswers(job,blank,index)
  assert.deepEqual(restored.answers,check.answers)
  assert(!restored.confirmed)
  assert(!screenStatus(restored).proof)
  assert(screenStatus({...restored,confirmed:true}).proof)
  assert.equal(collectAnswers([{job,check:restored}],index).changes.size,0)
})
test('common fields follow the candidate but pay and stories require the same role and question',()=>{
  for(const role of [other,{...job,title:'Lead'},{...job,url:other.url},{...job,company:'Other'}]){
    assert.deepEqual(restoreAnswers(role,blank,index).answers,['Yes','',''])
  }
  const questions=[{...work,choices:['True','False']},{...pay,label:'Minimum rate'},{...essay,limit:3}]
  assert.deepEqual(restoreAnswers(job,{...blank,questions},index).answers,blank.answers)
  assert.equal(commonAnswer({...work,label:'Are you authorized to work in Canada?'}),'')
  assert.equal(commonAnswer({...essay,label:'How many years of experience do you have with our company?'}),'')
  assert(commonAnswer({...essay,label:'How many years of experience do you have with SQL?'}))
})
test('respect user edits, cleared fields, expired forms and independently confirmed answers',()=>{
  for(const f of [{...blank,confirmed:true},{...blank,reason:'changed'},{...blank,at:0},{...blank,liveTitle:'Another job'}])
    assert.equal(restoreAnswers(job,f,index),f)
  assert.deepEqual(restoreAnswers(job,{...blank,edited:{1:true},answers:['No','','']},index).answers,['No','','I built reports.'])
  assert.equal(save({...check,at:0}).answerBook.length,0)
  assert.equal(save({...check,liveTitle:'Another job'}).answerBook.length,0)
})
test('a later profile draft never overrides a stored answer',async()=>{
  const city={label:'City',kind:'city',key:'city',choices:[]}
  const r={...blank,questions:[city],answers:['Miami, FL']}
  const restored=restoreAnswers(job,{...r,answers:['']},answerIndex(save(r)))
  assert.deepEqual((await draftAnswers(job,restored)).answers,['Miami, FL'])
})
test('updates replace the stored value, removal stops reuse and batch conflicts are explicit',()=>{
  const updated={...check,answers:['No','','']}
  const next=save(updated,save(check))
  assert.equal(next.answerBook.length,3)
  assert.deepEqual(restoreAnswers(other,blank,answerIndex(next)).answers,['No','',''])
  const reduced={...next,answerBook:next.answerBook.filter(x=>x.company)}
  assert.deepEqual(restoreAnswers(other,blank,answerIndex(reduced)).answers,blank.answers)
  const plan=collectAnswers([{job,check},{job:other,check:updated}],index)
  assert.throws(()=>withAnswers(data,plan))
})
test('AI context uses relevant evidence with no contact header, unrelated responses or protected questions',()=>{
  const turns=Array(5).fill({request:'Why?',feedback:'Be clear.',draft:'A clearer answer.'})
  const input=reviewInput({job,q:essay,text:'I built a report.',request:'Make it shorter',turns})
  assert.equal(input.conversation.length,3)
  assert(input.evidence.length>0)
  assert(!JSON.stringify(input).includes('@'))
  assert(!JSON.stringify(input).includes('555-0100'))
  assert.equal(reviewMode(choice),'off')
  assert.throws(()=>reviewInput({job,q:choice,text:'',request:'Explain',turns}))
  assert.equal(reviewInput({job,q:pay,text:'123456',request:'Explain',turns:[]}).current,'')
})
test('only the selected passage changes and invalid edits never apply',()=>{
  const parts=passages('resume',job.resume)
  assert.equal(parts.length,2)
  assert.equal(revise(job.resume,parts[0],'• Revised.'),job.resume.replace(parts[0].text,'• Revised.'))
  assert.throws(()=>revise('changed',parts[0],'New'))
  assert.throws(()=>revise('',{start:0,text:''},'x'.repeat(121),essay))
  assert.throws(()=>revise('',{start:0,text:''},'Yes',work))
  assert.equal(revise('',{start:0,text:''},'Edited answer',essay),'Edited answer')
})
test('assistant returns a preview only, ignores ineligible proposals and releases sessions on failure',async()=>{
  let destroyed=0
  const run=(q,reply)=>askReview({create:async()=>({prompt:async()=>reply,destroy:()=>destroyed++})},
    reviewInput({job,q,text:'',request:'Help',turns:[]}),new AbortController().signal,()=>{})
  const reply=JSON.stringify({feedback:'Be specific.',draft:'A suggested answer.'})
  assert.equal((await run(essay,reply)).draft,'A suggested answer.')
  assert.equal((await run(work,reply)).draft,'')
  assert.equal((await run({...essay,choices:['A','B']},reply)).draft,'')
  await assert.rejects(()=>run(essay,'invalid'))
  assert.equal(destroyed,4)
})

const usRole={...job,location:'US remote'}
const usIndex=answerIndex({answerBook:[
  {id:'common:workUS',value:'Yes'},
  {id:'common:workFreeUS',value:'Yes'},
  {id:'common:sponsorUS',value:'No'}
]})
const longNo='No – I am authorized to work in the U.S. and will not require sponsorship at any point in the future.'
function matchWork(label,role=usRole,choices=['Yes','No'],book=usIndex){
  const q={...work,label,choices,kind:choices.length?'combo':'text'}
  const restored=restoreAnswers(role,{...blank,questions:[q],answers:['']},book)
  assert(!restored.confirmed)
  assert.equal(collectAnswers([{job:role,check:restored}],book).changes.size,0)
  return restored.answers[0]
}
test('US authorization questions, including employer disclaimers, use a positive answer',()=>{
  for(const label of [
    'Are you legally eligible to work in the USA? (Note: sponsorship by Cardata not available)',
    'Are you eligible to work in the United States?',
    'Are you legally authorized to work in the country where this job is located without any restrictions?',
    'Are you legally eligible to work in the country in which you are applying?',
    'Are you authorized to work in the country for which you applied?',
    'Are you legally authorized to work in the country where this position is based?',
    'Are you legally authorized to work in the U.S. without visa sponsorship?',
    'Are you authorized to work in the United States?',
    'Can you legally work in the United States without sponsorship now or in the future?',
    'Can you work in the US without sponsorship?',
    'Do you have the legal right to work in the U.S.A.?'
  ])assert.equal(matchWork(label),'Yes',label)
  assert.equal(matchWork('Are you authorized to work in the United States?',usRole,['YES','NO']),'YES')
})
test('US sponsorship matches current, future and combined questions, including text and exact options',()=>{
  for(const label of [
    'Will you now, or in the future, require visa sponsorship? (please mark Yes if you are currently working on a student visa or OPT)',
    'Will you now or at any point in the future require sponsorship for employment Visa status (i.e. H-1B, work permit, etc)',
    'Do you now or will you at any time in the future require sponsorship?',
    'Will you require immigration sponsorship at any point in the future to maintain authorization to work in the United States?',
    'Will you require, now or in the future, sponsorship to work in the United States?',
    'Will you now or in the future require visa sponsorship for employment authorization?',
    'Do you currently need sponsorship?', 'Will you need sponsorship in the future?'
  ])assert.equal(matchWork(label),'No',label)
  assert.equal(matchWork('Do you now or will you in the future require any form of immigration sponsorship or work authorization support from Example to legally work in the United States (e.g. new visa, transfer, renewal, extension, green card, etc.)?',{...usRole,company:'Example'}),'No')
  assert.equal(matchWork('Do you require immigration sponsorship to work for Example in the United States?',{...usRole,company:'Example'}),'No')
  assert.equal(matchWork("In order for you to obtain or to maintain employment eligibility, will you now or in the future require the company's sponsorship for an immigration-related employment benefit (e.g. H-1B, TN, EAD, other work visa, etc.)?",usRole,[]),'No')
  assert.equal(matchWork('Do you now require, or will you in the future require, employer sponsorship to obtain or maintain authorization to work in the United States? This would include if currently working on visas such as H-1B, F-1/OPT, CPT, TN, O-1, E-3, or similar employment-authorized statuses.',usRole,[]),'No')
  assert.equal(matchWork('Would you, now or in the future, require immigration sponsorship for work authorization?',usRole,['Yes',longNo]),longNo)
})
test('the work defaults do not answer unrelated, mixed, reversed or non-US questions',()=>{
  for(const label of ['Are you legally authorized to work in Canada?','Can you work in the US and UK?',
    'Do you require sponsorship for Canada?', 'Do you NOT require sponsorship?', 'Are you a US citizen?',
    'Are you authorized to work in the USA and willing to relocate?', 'Do you agree to verify work eligibility?',
    'Will you require sponsorship or did you previously need a visa?', 'Do you have a security clearance?',
    'Are you authorized to work in the U.S.? Do you need sponsorship?'])assert.equal(matchWork(label),'',label)
  for(const location of ['Toronto, Canada','Remote','Remote; US Eastern hours','US or Canada','London, UK','New Zealand',''])
    assert.equal(matchWork('Will you need sponsorship?',{...job,location}),'',location)
  assert.equal(matchWork('Do you need sponsorship?',{...job,location:'Oakland, CA / remote; Florida eligibility unconfirmed'}),'No')
  assert.equal(matchWork('Will you require sponsorship?',usRole,['No – I need a visa','Other']),'')
  assert.equal(matchWork('Do you require sponsorship?',usRole,['Yes','No'],new Map()),'')
  assert.equal(matchWork('Do you require sponsorship?',usRole,['Yes','No'],new Map([['common:sponsorUS',{value:'Yes'}]])),'')
  assert.equal(matchWork('Are you authorized to work in the USA without sponsorship?',usRole,['Yes','No'],new Map([['common:workUS',{value:'Yes'}]])),'')
})

import {lookupKind,postingReply,payPassages} from './review-ai.mjs'
test('pay lookup reads the footer beyond model context without picking benefits or ARR',async()=>{
  const footer='Expected base compensation for this role is $130,000–$150,000 USD annually.'
  const role={...job,description:'Build products from $10M to $100M ARR. '+'Responsibilities. '.repeat(220)+footer+' Benefits include $3,000 wellness. '+'More details. '.repeat(120)}
  const input=reviewInput({job:role,q:pay,text:'123456',request:'What is the posted salary band?',turns:[]})
  assert.equal(lookupKind(input),'pay')
  assert.equal(input.posting,role.description.trim())
  assert.deepEqual(payPassages(input.posting),[footer])
  const result=await postingReply(input,role,null,new AbortController().signal)
  assert.equal(result.draft,'')
  assert.ok(result.feedback.includes(footer))
  assert.equal(lookupKind({...input,request:'do you have the whole text?'}),'source')
  assert.deepEqual(payPassages('Salary range\n$90,000 - $110,000'),['Salary range $90,000 - $110,000'])
})
test('summary lookup verifies role and only sends the public URL and signal',async()=>{
  const role={...job,descriptionKind:'summary'}
  const input=reviewInput({job:role,q:pay,text:'',request:'yes it does',turns:[]})
  const signal=new AbortController().signal
  assert.equal(lookupKind(input),'pay')
  const live={...job,description:'Base pay $120k to $140k.'}
  const result=await postingReply(input,role,async(...args)=>{assert.deepEqual(args,[job.url,signal]);return live},signal)
  assert.match(result.feedback,/\$120k/)
  for(const read of [null,async()=>{throw Error()},async()=>({...live,title:'Wrong'}),async()=>({...job,description:""})]){
    assert.match((await postingReply(input,role,read,signal)).feedback,/summary.*don’t know/)
  }
})

import {resolvePosting} from './review-ai.mjs'
test('every review mode gets the beginning, middle and end of the verified public description',async()=>{
  const partial={...job,descriptionKind:'summary'}
  const description='Opening. '+'a '.repeat(2400)+'Travel once a quarter. '+'b '.repeat(2200)+'Closing.'
  const signal=new AbortController().signal
  const role=await resolvePosting(partial,async(...args)=>{
    assert.deepEqual(args,[job.url,signal])
    return {...job,description}
  },signal)
  assert.equal(partial.description,job.description)
  for(const q of [essay,work,pay,undefined]){
    const input=reviewInput({job:role,q,text:'',request:'Using the entire job posting, how often is travel required?',turns:[]})
    assert.equal(lookupKind(input),'')
    const model={create:async()=>({destroy(){},prompt:async body=>{
      assert.equal(JSON.parse(body).posting,description)
      return JSON.stringify({feedback:'Once a quarter.',draft:''})
    }})}
    assert.equal((await askReview(model,input,signal,()=>{})).feedback,'Once a quarter.')
  }
  const mismatch=await resolvePosting(partial,async()=>({...job,company:'Elsewhere',description}),signal)
  assert.equal(mismatch.description,job.description)
  assert.equal(mismatch.reviewUnavailable,true)
  assert.equal(await resolvePosting(role,null,signal),role)
})
test('oversized review scans every section and passes the relevant original text to the editor',async()=>{
  const description='Start. '+'alpha '.repeat(2800)+'RELOCATION required. '+'omega '.repeat(2700)+'End.'
  const input=reviewInput({job:{...job,description},q:essay,text:'',request:'Is relocation required?',turns:[]})
  let seen='',created=0,destroyed=0
  const model={create:async()=>{
    created++
    return {contextWindow:4200,contextUsage:100,measureContextUsage:async body=>body.length,
      destroy(){destroyed++},prompt:async body=>{
        assert.ok(body.length<4200)
        const data=JSON.parse(body)
        if(data.passages){
          seen+=data.passages.map(p=>p.text).join('')
          return JSON.stringify({indices:data.passages.filter(p=>p.text.includes('RELOCATION')).map(p=>p.index)})
        }
        assert.match(data.posting,/RELOCATION required/)
        return JSON.stringify({feedback:'Yes.',draft:''})
      }}
  }}
  const result=await askReview(model,input,new AbortController().signal,()=>{})
  assert.equal(result.sectioned,true)
  assert.equal(seen,description)
  assert.equal(created,destroyed)
})

const profileExample=(text,topics=[],limits=[])=>({job:'studio',text,topics,limits})
const profile={
  contact:'Alex Taylor\nprivate@example.org',
  jobs:[{id:'studio',name:'Studio'}],
  items:[
    profileExample('Built product reports for the engineering department.'),
    profileExample('Led engineering planning and sprint refinement for the backlog.'),
    profileExample('Partnered with Engineering on technical tradeoffs and platform constraints.'),
    profileExample('Investigated API failures across system boundaries.'),
    profileExample('Gathered feedback from internal users and helped prioritize changes.',
      ['customer insight','discovery','customer interviews','local tag'],['Internal users only. Confirm direct ownership.']),
    profileExample('Visited a private site and recorded customer insight.', ['discovery'])
  ]
}
test('review compares the same relevant profile evidence for every choice and blank selection',async()=>{
  for(const [label,choices,expected] of [
    ['How do you gather customer insights?', ['Sales shares findings','I conduct customer interviews','I set discovery standards'],[4]],
    ['How do you collaborate with Engineering?', ['Hand off requirements','Discuss APIs, technical tradeoffs and constraints','Set platform architecture'],[2,3]],
    ['Describe your product execution', ['Write product reports','Lead sprint refinements and manage the backlog','Set delivery standards'],[1]]
  ]){
    const q={label,choices,kind:'combo'}
    let first
    for(const text of ['',...choices]){
      const input=reviewInput({job,q,profile,text,request:'Compare choices',turns:[]})
      assert.equal(input.evidenceSource,'Career profile')
      assert.deepEqual(input.evidence.slice(0,expected.length).map(e=>e.example),expected.map(i=>profile.items[i].text))
      assert.deepEqual(input.evidence,first??=input.evidence)
      assert(!/private site|local tag|private@/.test(JSON.stringify(input)))
      const model={create:async opts=>{
        assert.match(opts.initialPrompts[0].content,/selection and option wording are never proof/)
        return {prompt:async body=>{
          const payload=JSON.parse(body)
          assert.deepEqual(payload.choices,choices)
          assert.deepEqual(payload.evidence,first)
          if(expected[0]===4)assert.match(payload.evidence[0].limits,/Internal users only/)
          return JSON.stringify({feedback:'Check ownership.',draft:choices[1]})
        },destroy(){}}
      }}
      const result=await askReview(model,input,new AbortController().signal,()=>{})
      assert.equal(result.draft,text===choices[1]?'':choices[1])
    }
  }
})
test('missing evidence, incomplete menus and sensitive fields cannot yield a menu revision',async()=>{
  const q={label:'How do you gather customer insights?',kind:'select-one',choices:['Research','Interviews']}
  const get=(profile,q2=q)=>reviewInput({job,profile,q:q2,text:'',request:'Recommend one',turns:[]})
  const model={create:async()=>({prompt:async()=>JSON.stringify({feedback:'Check.',draft:'Research'}),destroy(){}})}
  for(const input of [get(null),get({...profile,contact:'Another Candidate'}),get(profile,{...q,choices:['Research','X'.repeat(310)]}),get(profile,work)]){
    if(!input.incompleteChoices){
      assert.notEqual(input.evidenceSource,'Career profile')
      assert.deepEqual(input.evidence,[])
    }
    assert.equal((await askReview(model,input,new AbortController().signal,()=>{})).draft,'')
  }
  const fromResume=get(null,{...q,label:'How have you used Power BI dashboards?'})
  assert.equal(fromResume.evidenceSource,'Résumé')
  assert.match(fromResume.evidence[0].example,/Power BI/)
  const report={...blank,questions:[q],answers:['']}
  assert.deepEqual((await draftAnswers(job,report,profile)).answers,[''])
})

import {chat,documents,stageChanges,screeningContext} from './application-chat.mjs'
const both={...job,descriptionKind:'full',coverLetter:'Dear team,\n\nMy work includes weekly reporting.',versions:[{number:1,resume:'Previous version'}]}
test('application review can change both documents while preserving headers, ordering and unselected text',()=>{
  const rows=documents(both)
  const edits=[{id:'R2',after:'• First change'},{id:'R3',after:'• Second change'},{id:'L5',after:'I built weekly reporting tools.'}]
  assert.deepEqual(stageChanges(both,rows,edits),{
    resume:both.resume.split('•')[0]+'• First change\n• Second change',coverLetter:'Dear team,\n\nI built weekly reporting tools.'})
  assert.deepEqual(Object.keys(stageChanges(both,rows,edits.slice(0,1))),['resume'])
  for(const invalid of [[edits[0],edits[0]],[{id:'R1',after:'new header'}],[{id:'R2',after:'test@example.org'}],[{id:'unknown',after:'new text'}]])
    assert.throws(()=>stageChanges(both,rows,invalid))
  assert.throws(()=>stageChanges({...both,resume:'edited'},rows,[edits[0]]))
})
test('whole application includes profile, questions, prior versions and follow-ups but protects personal answers',async()=>{
  const questions=screeningContext({questions:[work,pay,essay],answers:['Yes','129000','Built reporting tools']})
  const profile={contact:job.resume,items:[{job:'j',text:'Alternative project',limits:['test only']}],jobs:[{id:'j',name:'Retail'}],skills:[]}
  let body,closed=0
  const model={create:async()=>({destroy(){closed++},prompt:async raw=>{
    body=raw
    return JSON.stringify({feedback:'Explain results',changes:[{id:'R2',after:'• Reporting',why:'focus'},{id:'Z',after:'no',why:'bad'}]})
  }})}
  const params={model,job:both,profile,questions,turns:[],request:'Revise the summary',signal:new AbortController().signal,progress(){}}
  const reply=await chat(params)
  assert.equal(reply.changes.length,1)
  assert.equal(reply.skipped,1)
  for(const phrase of ['Alternative project','Previous version','Built reporting tools','weekly reporting','Analyze sales','Power BI dashboards'])assert(body.includes(phrase))
  assert.doesNotMatch(body,/129000|@example|555-0100|"Yes"/)
  await chat({...params,profile:{...profile,contact:'Other'},turns:[reply],request:'Revise'})
  assert.match(body,/Explain results/)
  assert.doesNotMatch(body,/Alternative project/)
  assert.equal(closed,2)
})
test('long applications review every section and report summarized context',async()=>{
  let seen='',calls=0
  const model={create:async()=>({destroy(){},prompt:async (body,opts)=>{
    if(!calls++)throw Object.assign(Error(),{name:'QuotaExceededError'})
    if(opts.responseConstraint)return '{"feedback":"Done","changes":[]}'
    seen+=body
    return 'summary'
  }})}
  const answer=await chat({job:{...both,description:'start '+'x'.repeat(19000)+' end-marker'},questions:[],turns:[],request:'review',model,progress(){},signal:new AbortController().signal})
  assert(answer.sectioned&&seen.includes('start')&&seen.includes('end-marker'))
})

import {sectionIssue,resumeLines} from './resume-sections.mjs'
const cv=[
  'ALEX TAYLOR','Orlando, FL | alex@example.org','TECHNICAL PRODUCT MANAGER',
  'Product owner on billing platforms who prioritizes by business value.',
  'SKILLS','SQL • Roadmap prioritization • APIs',
  'EXPERIENCE','Independent AI Product Development','Product Lead | 05/2024 – Present',
  '• Built a tool to help teams prioritize projects.',
  'Example Billing Inc.','Business Analyst | 06/2021 – 05/2024',
  '• Defined payment terms for new accounts.',
  'SELECTED COURSE PROJECTS','• Forecasting — Evaluated forecasting models.',
  'EDUCATION & CREDENTIALS','Example University | BS Engineering'
].join('\r\n')
const tooMuch='Product owner on billing platforms. I reduced the product catalog by 50% and defined requirements. I helped define billing setup, payment terms, invoice preferences, and activation requirements for new customer accounts. Conducted regular discovery conversations to understand pain points and prioritize engineering work.'
test('implicit summary, employer boundaries, course projects and credentials use distinct rules',()=>{
  const parts=passages('resume',cv)
  assert.deepEqual(parts.map(r=>r.section),['summary','skills','project','experience','project','education'])
  assert.equal(parts[3].employer,'Example Billing Inc.')
  assert.equal(revise(cv,parts[3],'• Defined billing terms.'),cv.replace(parts[3].text,'• Defined billing terms.'))
  for(const [n,text] of [[0,tooMuch],[0,'word '.repeat(56)],[0,'One. Two. Three. Four.'],[0,'Product owner.\n• More facts.'],[1,'Led billing work.'],[2,'A new project'],[3,'• I defined terms.'],[4,'• New name — Other work'],[5,'Example University | MS Engineering']])
    assert(sectionIssue(parts[n],text),text)
  assert.equal(sectionIssue(parts[5],'Example University — BS Engineering'),'')
  assert.equal(sectionIssue(parts[1],'APIs • SQL • Roadmap prioritization'),'')
  assert.equal(resumeLines('PERSON\nProfessional Summary:\nProduct owner in payments.')[2].section,'summary')
  assert.equal(resumeLines('PERSON\nProjects\n• Built a test.')[2].section,'project')
})
test('line editor retries inappropriate summary once, suppresses repeat mistakes and leaves letters alone',async()=>{
  const part=passages('resume',cv)[0]
  const input=reviewInput({job:{...both,resume:cv},part,label:'Résumé',text:part.text,request:'Improve',turns:[]})
  let attempts=0
  const shorter='Billing product owner experienced in payment migrations.'
  const model={create:async options=>({destroy(){},prompt:async raw=>{
    assert.match(options.initialPrompts[0].content,/Professional summary/)
    assert.equal(JSON.parse(raw).section,'summary')
    return JSON.stringify({feedback:'Updated',draft:++attempts===2?shorter:tooMuch})
  }})}
  const ask=()=>askReview(model,input,new AbortController().signal,()=>{})
  assert.equal((await ask()).draft,shorter)
  assert.equal((await ask()).draft,'')
  assert.equal(attempts,4)
  assert.equal(revise('Dear team',{start:0,text:'Dear team'},'I work in billing.'),'I work in billing.')
})
test('application editor excludes an oversized summary while retaining independent safe changes',async()=>{
  const role={...both,resume:cv},rows=documents(role)
  const model={create:async options=>({destroy(){},prompt:async raw=>{
    assert.match(options.initialPrompts[0].content,/Professional summary/)
    const {current}=JSON.parse(raw)
    const id=section=>current.find(r=>r.section===section).id
    return JSON.stringify({feedback:'Review',changes:[
      {id:id('summary'),after:tooMuch,why:'scope'},
      {id:id('experience'),after:'• Defined billing terms.',why:'shorten'},
      {id:current.at(-1).id,after:'I specialize in billing.',why:'target'}
    ]})
  }})}
  const out=await chat({job:role,questions:[],turns:[],request:'Improve both',model,signal:new AbortController().signal,progress(){}})
  assert.equal(out.skipped,1)
  assert.match(out.issues[0],/Professional summary/)
  const patch=stageChanges(role,rows,out.changes)
  assert(patch.resume.includes('Product owner on billing platforms')&&patch.resume.includes('• Defined billing terms.'))
  assert(patch.coverLetter.includes('I specialize in billing.'))
  assert.throws(()=>stageChanges(role,rows,[{id:rows.find(r=>r.section==='summary').id,after:tooMuch}]))
})

import {intent} from './application-chat.mjs'
const compareProjects='Compare the selected projects with alternatives in my profile. Rank them for this role and explain what to keep, replace or remove. Discuss first.'
test('project comparison yields named recommendations even when the model returns unrelated edits',async()=>{
  const role={...both,resume:cv,description:'Own backlog prioritization and collect user feedback.'}
  const profile={contact:cv,jobs:[],items:[{job:'EMP-INDEPENDENT',text:'Built Beacon to track user feedback and backlog prioritization.',limits:[]}]}
  const model={create:async()=>({destroy(){},prompt:async raw=>{
    const payload=JSON.parse(raw)
    assert(payload.current.some(r=>r.section==='summary'))
    assert(payload.current.some(r=>r.text.includes('weekly reporting')))
    return JSON.stringify({feedback:'I will rank them.',changes:[{id:'R2',after:'irrelevant',why:'AI'}]})
  }})}
  const out=await chat({job:role,profile,questions:[],turns:[],request:compareProjects,model,signal:new AbortController().signal,progress(){}})
  assert.equal(intent(compareProjects),'rank')
  assert.equal(out.skipped,0)
  assert.deepEqual(out.changes,[])
  assert.match(out.feedback,/1\. Beacon/)
  assert.match(out.feedback,/Replace with Beacon/)
  assert.doesNotMatch(out.feedback,/I will/)
})
test('discussion excludes model edits and includes both documents regardless of returned line ID',async()=>{
  const model={create:async()=>({destroy(){},prompt:async raw=>{
    const {current}=JSON.parse(raw)
    assert(current.some(x=>x.section==='experience')&&current.some(x=>x.id.startsWith('L')))
    return JSON.stringify({feedback:'Check your letter.',changes:[{id:'R2',after:'• A replacement',why:'test'}]})
  }})}
  const out=await chat({job:both,questions:[],turns:[],request:'Do not rewrite anything. Discuss first.',model,signal:new AbortController().signal,progress(){}})
  assert.deepEqual(out.changes,[])
  assert.equal(out.skipped,0)
  assert.equal(intent('Revise both documents'),'edit')
  assert.equal(intent('Which projects are strongest?'),'rank')
})

test('work facts require a consistent U.S. location for generic questions',()=>{
  const generic='Do you now or will you in the future need sponsorship?'
  const eligible='Are you authorized to work in the United States?'
  for(const location of ['Miami, Florida','Miami FL','Miami, FL','Florida','Remote · New York',
    'Washington, D.C.','Indianapolis, Indiana','US remote','San Francisco, CA, United States']){
    assert.equal(matchWork(generic,{...job,location}),'No',location)
  }
  for(const location of ['Bengaluru, IN','Remote, CA','Berlin, DE','Remote - IN','Georgia','US / IN','Florida eligibility unconfirmed',
    'Remote (US Eastern hours)','Remote - US time zones','United States / Portugal','Canada or USA',
    'Florida / London','U.S. & Argentina','Toronto, CA','Remote worldwide','Remote, US hours']){
    assert.equal(matchWork(generic,{...job,location}),'',location)
  }
  for(const location of ['Bengaluru, IN','Toronto, Canada','US or Portugal','US / London','London, UK']){
    assert.equal(matchWork(eligible,{...job,location}),'',location)
  }
  assert.equal(matchWork(generic,{...job,country:'us',location:'Indianapolis, IN'}),'No')
  assert.equal(matchWork(generic,{...job,country:'CA',location:'United States'}),'')
  assert.equal(matchWork(eligible,{...job,country:'US',location:'Toronto, Canada'}),'')
  assert.equal(matchWork(generic,{...job,country:'US',location:'Remote'}),'No')
  assert.equal(matchWork(eligible,{...job,location:'Remote'}),'Yes')
})
test('sponsorship at the end of a question retains its time period and answer scope',()=>{
  for(const label of ['Do you require visa sponsorship now or in the future?',
    'Will you need sponsorship, now or at any time in the future?',
    'Will you, now or in the future, require sponsorship to work for our company?',
    'Do you currently or will you in the future require sponsorship?']){
    assert.equal(matchWork(label),'No',label)
    assert.equal(commonAnswer({...work,label},usRole),'sponsorUS')
    assert.equal(matchWork(label,usRole,['Yes','No'],new Map([['common:sponsorNowUS',{value:'No'}]])),'')
  }
  for(const label of ['Are you legally authorized to work in the United States for any employer?',
    'Are you authorized to work for any employer in the U.S.?']){
    assert.equal(matchWork(label),'Yes')
    assert.equal(matchWork(label,usRole,['Yes','No'],new Map([['common:workUS',{value:'Yes'}]])),'')
  }
  assert.equal(matchWork('2. Are you legally eligible to work in the USA? (Note: sponsorship by Example not available)'),'Yes')
  assert.equal(matchWork('Do you require sponsorship now or in the future?',usRole,['No','NO','Yes']),'')
  assert.equal(matchWork('Are you legally authorized to work for any employer and willing to relocate?'),'')
  assert.equal(matchWork('Do you require sponsorship or relocation assistance now or in the future?'),'')
  const form={...blank,questions:[{...work,label:'Do you require visa sponsorship now or in the future?'}],answers:['']}
  const first=restoreAnswers(usRole,form,usIndex)
  assert.deepEqual(first.answers,['No'])
  assert(!screenStatus(first).proof)
  for(const answer of ['Yes','']){
    const edited={...first,answers:[answer],edited:{0:true}}
    assert.equal(restoreAnswers(usRole,edited,usIndex),edited)
  }
  assert.equal(restoreAnswers({...usRole,location:'Bengaluru, IN'},form,usIndex).answers[0],'')
})

test('sponsorship without a time period never guesses from one period or conflicting facts',()=>{
  const facts=(now,future,both)=>new Map([
    ['common:sponsorNowUS',{value:now}],['common:sponsorFutureUS',{value:future}],['common:sponsorUS',{value:both}]
  ].filter(([,entry])=>entry.value))
  const current='Do you currently require sponsorship?',later='Will you require sponsorship in the future?'
  const mixed=facts('No','Yes')
  for(const label of ['Do you require sponsorship?','Do you require visa sponsorship?','Will you require visa sponsorship?']){
    for(const book of [mixed,facts('Yes','No'),facts('No'),facts(null,'No'),facts('No','Yes','No'),facts('No','No','Yes')])
      assert.equal(matchWork(label,usRole,['Yes','No'],book),'',label)
    assert.equal(matchWork(label,usRole,['Yes','No'],facts('No','No')),'No')
    assert.equal(matchWork(label,usRole,['YES','NO'],facts(null,null,'No')),'NO')
    assert.equal(matchWork(label,{...usRole,location:'Canada'}),'')
  }
  assert.equal(matchWork(current,usRole,['Yes','No'],mixed),'No')
  assert.equal(matchWork(later,usRole,['Yes','No'],mixed),'Yes')
  const general='Do you require visa sponsorship?'
  const form={...blank,questions:[{...work,label:general}],answers:['No']}
  const book=answerIndex(withAnswers({},collectAnswers([{job:usRole,check:form}],new Map())))
  assert.equal(matchWork(general,usRole,['Yes','No'],book),'No')
  for(const label of [current,later,'Will you now or in the future require sponsorship?'])
    assert.equal(matchWork(label,usRole,['Yes','No'],book),'')
  const old=new Map([['common:sponsorNowUS',{value:'No',label:general}]])
  assert.equal(matchWork(current,usRole,['Yes','No'],old),'')
})

import {claimIssue} from './claim-review.mjs'
const claimJob={company:'NewCo',title:'Analyst',descriptionKind:'full',
  description:'Tableau and PMP required. Cut errors by 40%.',
  resume:'ALEX EXAMPLE\nEXPERIENCE\nNorthwind\n2020 – 2023\n• Tested invoices.',
  coverLetter:'I checked invoices.'}
test('both material editors block unsupported claims and retain grounded paraphrases',()=>{
  const rows=documents(claimJob),part=rows.find(r=>r.section==='experience')
  for(const after of ['• Cut errors by 40%.','• Saved $18,000.','• Used Tableau.',
    '• Worked at Contoso.','• Earned a PMP credential.','• Led invoice testing.']){
    assert.throws(()=>revise(claimJob.resume,part,after),/Check evidence/)
    assert.throws(()=>stageChanges(claimJob,rows,[{id:part.id,after,decision:'accepted'}]),/Check evidence/)
  }
  const after='• Checked invoices.'
  assert.equal(revise(claimJob.resume,part,after),stageChanges(claimJob,rows,[{id:part.id,after}]).resume)
  assert.equal(claimIssue({text:'Built Power BI reports.'},'Created Power BI reports.'),'')
  assert(claimIssue({text:'Reduced errors by 40%.'},'Increased sales by 40%.'))
  assert(claimIssue({text:'Reduced errors by 40%.'},'Reduced costs by 40%.'))
  assert.equal(claimIssue({text:'Reduced errors by 40%.'},'Cut errors by 40%.'),'')
  assert(claimIssue({text:'Did not use Tableau.'},'Used Tableau.'))
})
test('only matching, unrestricted, employer-specific evidence can support added claims',()=>{
  const rows=documents(claimJob),part=rows.find(r=>r.section==='experience')
  const after='• Tested invoices using Tableau.',changes=[{id:part.id,after}]
  const item={job:'n',text:'Tested invoices using Tableau.'}
  const profile={contact:'ALEX EXAMPLE',items:[item],jobs:[{id:'n',name:'Northwind'}]}
  assert.equal(stageChanges(claimJob,rows,changes,profile).resume,revise(claimJob.resume,part,after,null,claimJob,profile))
  for(const patch of [{contact:'OTHER'},{jobs:[{id:'n',name:'Elsewhere'}]},
    {items:[{...item,limits:['Training only']}]},{items:[{...item,text:'Tested sales using Tableau.'}]}])
    assert.throws(()=>stageChanges(claimJob,rows,changes,{...profile,...patch}),/Check evidence/)
})
test('questionable AI edits stay correctable without staging a partial batch or trusting AI flags',async()=>{
  const rows=documents(claimJob),resume=rows.find(x=>x.section==='experience'),letter=rows.at(-1)
  const model={create:async()=>({destroy(){},prompt:async()=>JSON.stringify({feedback:'Check scope.',changes:[
    {id:resume.id,after:'• Tested invoices using Tableau.',why:'Job requires it.',verified:true},
    {id:letter.id,after:'I tested invoices.',why:'Direct.'}]})})}
  const params={model,job:claimJob,questions:[],turns:[],progress(){},signal:new AbortController().signal}
  assert.deepEqual((await chat({...params,request:'Discuss first'})).changes,[])
  const {changes}=await chat({...params,request:'Revise both documents'})
  assert.equal(changes.length,2)
  assert.throws(()=>stageChanges(claimJob,rows,changes),/Tableau/)
  assert.deepEqual(stageChanges(claimJob,rows,changes.slice(1)),{coverLetter:'I tested invoices.'})
  changes[0].after='• Checked invoices.'
  assert(stageChanges(claimJob,rows,changes).resume.endsWith('Checked invoices.'))
  assert(claimJob.resume.endsWith('Tested invoices.'))
  assert.throws(()=>stageChanges({...claimJob,resume:'changed'},rows,changes),/changed/)
})

test('binds quantities to outcomes and keeps contribution limits in both document editors',()=>{
  const original='Reduced errors by 40% and costs by 10%.'
  for(const [before,after] of [
    [original,'Cut costs by 40% and errors by 10%.'],
    [original,'Reduced costs by 40%.'],
    ['Reviewed $2M in sales.','Generated $2M in sales.'],
    ['Monitored errors.','Reduced errors.'],
    ['Assisted a team that led testing.','Led testing.'],
    ['Helped reduce costs by 15%.','Reduced costs by 15%.'],
    ['Cut costs by up to 25%.','Cut costs by 25%.']
  ]){
    const role={...claimJob,coverLetter:before},rows=documents(role),line=rows.at(-1)
    assert.throws(()=>revise(before,line,after),/Check evidence/,after)
    assert.throws(()=>stageChanges(role,rows,[{id:line.id,after}]),/Check evidence/,after)
  }
  for(const [before,after] of [[original,'Cut costs by 10% and errors by 40%.'],
    [original,'Cut errors by 40%.'],['Reviewed $2M in sales.','Analyzed $2M in sales.'],
    ['Helped reduce costs by 15%.','Assisted in cutting costs by 15%.'],
    ['Cut costs by up to 25%.','Reduced costs by up to 25%.']])
    assert.equal(claimIssue({text:before},after),'',after)
})

test('Core #91 claim probes require specific unrestricted evidence in both editors',()=>{
  for(const [before,after] of [
    ['Reduced errors by 10% and costs by 30%.','Reduced errors by 30% and costs by 10%.'],
    ['Reduced errors by 40%.','Reduced errors to 40%.'],
    ['Reviewed 20 invoices.','Reviewed 20 invoices and processed 20 invoices.'],
    ['Did not use Tableau.','Used Tableau without help.'],
    ['Reviewed 20 invoices.','Reviewed 20 invoices monthly.'],
    ['Used Excel.','Used Excel and R.'],
    ['Tested invoices.','Tested invoices for ten years.'],
    ['Costs fell as sales rose.','Costs rose as sales fell.'],
    ['Reduced costs as sales increased.','Increased costs as sales decreased.'],
    ['Led reporting after supporting testing.','Led testing after supporting reporting.'],
    ['Led reporting and supported testing.','Led testing with support from reporting.'],
    ['Reduced costs by up to 20% and increased sales.','Reduced costs by 20% and increased sales.'],
    ['Supported the team lead.','Was the team lead.']
  ]){
    const job={...claimJob,resume:claimJob.resume.replace('Tested invoices.',before)}
    const rows=documents(job),part=rows.find(x=>x.section==='experience')
    const draft='• '+after,edits=[{id:part.id,after:draft}]
    const profile={contact:'ALEX EXAMPLE',items:[{job:'n',text:after}],jobs:[{id:'n',name:'Northwind'}]}
    for(const evidence of [undefined,{...profile,items:[{...profile.items[0],limits:['Training only']}]}]){
      assert.throws(()=>revise(job.resume,part,draft,null,job,evidence),/Check evidence/,after)
      assert.throws(()=>stageChanges(job,rows,[{id:rows.at(-1).id,after:'I tested invoices.'},...edits],evidence),/Check evidence/,after)
    }
    assert.equal(revise(job.resume,part,draft,null,job,profile),stageChanges(job,rows,edits,profile).resume)
  }
  assert.equal(claimIssue({text:'Reviewed 20 invoices.'},'Checked 20 invoices.'),'')
  assert.equal(claimIssue({text:'Did not use Tableau.'},'I did not use Tableau.'),'')
  assert.equal(claimIssue({text:'Used R and Excel.'},'Used Excel and R.'),'')
})

test('Core #91 keeps direction tied to each metric and flags expanded responsibility',()=>{
  for(const [before,after] of [
    ['Increased costs by 10% and reduced errors by 30%.','Reduced costs by 10% and increased errors by 30%.'],
    ['Costs rose by 10% then errors fell by 30%.','Costs fell by 10% then errors rose by 30%.'],
    ['Reduced costs by 10% and errors by 30%.','Cut costs by 10% while increasing errors by 30%.'],
    ['Observed the team using Tableau.','Used Tableau.'],
    ['Did not use SQL.','Did not use SQL. Used SQL daily.'],
    ['Tested invoices.','Tested invoices with powerbi.'],
    ['Assisted with testing.','Ran testing.']
  ]){
    const job={...claimJob,resume:claimJob.resume.replace('Tested invoices.',before)}
    const rows=documents(job),part=rows.find(r=>r.section==='experience'),draft='• '+after
    assert.throws(()=>revise(job.resume,part,draft),/Check evidence/,after)
    assert.throws(()=>stageChanges(job,rows,[{id:part.id,after:draft}]),/Check evidence/,after)
  }
  assert.equal(claimIssue({text:'Increased costs by 10% and reduced errors by 30%.'},'Cut errors by 30% and increased costs by 10%.'),'')
  assert.equal(claimIssue({text:'Reduced costs by 10% and errors by 30%.'},'Cut errors by 30% and reduced costs by 10%.'),'')
  assert.equal(claimIssue({text:'Observed the team using Tableau.'},'Shadowed the team using Tableau.'),'')
})

test('#46 checks unnumbered outcomes and responsibility per activity in both editors',()=>{
  for(const [before,after] of [
    ['Reduced costs and increased sales.','Increased costs and reduced sales.'],
    ['Costs rose while sales fell.','Sales rose while costs fell.'],
    ['Assisted with testing and led reporting.','Led testing and assisted with reporting.'],
    ['Led client reporting and supported client testing.','Supported client reporting and led client testing.'],
    ['Assisted with testing and reporting.','Led testing and assisted with reporting.']
  ]){
    const job={...claimJob,resume:claimJob.resume.replace('Tested invoices.',before)}
    const rows=documents(job),part=rows.find(r=>r.section==='experience'),draft='• '+after
    assert.throws(()=>revise(job.resume,part,draft),/Check evidence/,after)
    assert.throws(()=>stageChanges(job,rows,[{id:part.id,after:draft}]),/Check evidence/,after)
  }
  assert.equal(claimIssue({text:'Reduced costs and increased sales.'},'Boosted sales and cut costs.'),'')
  assert.equal(claimIssue({text:'Assisted with testing and led reporting.'},'Led reporting and supported testing.'),'')
  assert.equal(claimIssue({text:'Reduced costs and errors.'},'Cut errors and reduced costs.'),'')
})

test('#92 permits dropping a number and reordering supported work in both editors',()=>{
  for(const [before,after] of [
    ['Reduced costs by 20% and increased sales.','Reduced costs and increased sales.'],
    ['Reduced costs and errors.','Cut errors and reduced costs.'],
    ['Costs fell as sales rose.','Sales rose while costs fell.'],
    ['Led reporting after supporting testing.','Supported testing and led reporting.'],
    ['Led reporting and analysis and supported testing.','Supported testing and led analysis and reporting.']
  ]){
    const job={...claimJob,resume:claimJob.resume.replace('Tested invoices.',before)}
    const rows=documents(job),part=rows.find(r=>r.section==='experience'),draft='• '+after
    const expected=job.resume.replace(part.text,draft)
    assert.equal(revise(job.resume,part,draft),expected)
    assert.equal(stageChanges(job,rows,[{id:part.id,after:draft}]).resume,expected)
  }
})

for (const [before,after,allow=false] of [
  ['Coordinated scheduling and helped with onboarding.','Coordinated onboarding and helped with scheduling.'],
  ['Coordinated scheduling and helped with onboarding.','Helped with onboarding and coordinated scheduling.',true],
  ['Managed intake and assisted with billing.','Assisted with intake while managing billing.'],
  ['Led reporting and supported testing.','Led reporting and testing with support from analysts.'],
  ['Led reporting and supported testing.','Supported reporting while leading testing.'],
  ['Led reporting and supported testing.','Supported testing while leading reporting.',true],
  ['During the pilot, delays decreased and renewals increased.','During the pilot, renewals decreased and delays increased.'],
  ['During the pilot, delays decreased and renewals increased.','Renewals increased as delays decreased during the pilot.',true],
  ['Reviewed at most 35 requests per shift.','Reviewed up to 35 requests per shift.',true],
  ['Processed up to 12 orders per shift.','Processed at most 12 orders per shift.',true],
  ['Processed up to 12 orders per shift.','Processed at least 12 orders per shift.'],
  ['Processed up to 12 orders per shift.','Processed up to 12 orders per day.'],
  ['Documented returns at Alder Works.','Automated returns at Alder Works.'],
  ['Documented returns at Alder Works.','Recorded returns at Alder Works.',true],
  ['In a statistics course, I modeled demand.','As a paid analyst, I modeled demand.'],
  ['In a statistics course, I modeled demand.','I modeled demand in a statistics course.',true],
  ['Forecast sales for a class project.','Forecast sales for an employer.'],
  ['Forecast sales for a class project.','Forecast sales as coursework.',true]
]){
  test('#46 '+(allow?'accepts ':'flags ')+after+' (both editors)',()=>{
    const job={...claimJob,coverLetter:before}
    const rows=documents(job),row=rows.at(-1)
    const edits=[()=>revise(before,row,after,null,job),
      ()=>stageChanges(job,rows,[{id:row.id,after}]).coverLetter]
    for(const edit of edits)if(allow)assert.equal(edit(),after)
    else assert.throws(edit,/Check evidence/)
    assert.equal(job.coverLetter,before)
  })
}

test('#46 automation evidence must match the current employer and be unrestricted',()=>{
  const job={...claimJob,resume:claimJob.resume.replace('Tested invoices.','Documented returns.')}
  const rows=documents(job),part=rows.find(r=>r.section==='experience'),after='• Automated returns.'
  const profile={contact:'ALEX EXAMPLE',jobs:[{id:'n',name:'Northwind'},{id:'b',name:'Birch Lab'}]}
  const check=items=>{
    const evidence={...profile,items}
    return [()=>revise(job.resume,part,after,null,job,evidence),
      ()=>stageChanges(job,rows,[{id:part.id,after}],evidence).resume]
  }
  for(const item of [{job:'b',text:after},{job:'n',text:after,limits:['Training only']}]){
    for(const edit of check([item]))assert.throws(edit,/Check evidence/)
  }
  for(const edit of check([{job:'n',text:after}]))assert.equal(edit(),job.resume.replace(part.text,after))
})

test('#46 checks unfamiliar outcomes and mixed activities without assuming word order',()=>{
  for(const [before,wrong,right] of [
    ['During rollout, complaints dropped and referrals grew.','Referrals dropped and complaints grew.','Referrals grew while complaints dropped.'],
    ['Escalations fell and signups rose.','Escalations rose and signups fell.','Signups rose while escalations fell.'],
    ['Arranged workshops and assisted with billing.','Arranged billing and assisted with workshops.','Assisted with billing and arranged workshops.']
  ]){
    const role={...claimJob,coverLetter:before},rows=documents(role),part=rows.at(-1)
    for(const edit of [text=>revise(before,part,text),text=>stageChanges(role,rows,[{id:part.id,after:text}]).coverLetter]){
      assert.throws(()=>edit(wrong),/Check evidence/)
      assert.equal(edit(right),right)
    }
  }
})

test('#46 rejects an activity copied from another employer unless separately supported here',()=>{
  const role={...claimJob,resume:claimJob.resume.replace('Tested invoices.','Reviewed shipments at Northwind.')}
  const rows=documents(role),part=rows.find(r=>r.section==='experience')
  const profile={contact:'ALEX EXAMPLE',jobs:[{id:'a',name:'Northwind'},{id:'b',name:'Cloud Pine'}],
    items:[{job:'b',text:'Scheduled shipments at Cloud Pine.'}]}
  const after='• Scheduled shipments at Northwind.'
  for(const edit of [text=>revise(role.resume,part,text,null,role,profile),
    text=>stageChanges(role,rows,[{id:part.id,after:text}],profile).resume]){
    assert.throws(()=>edit(after),/different employer/)
    assert.ok(edit('• Checked shipments at Northwind.').endsWith('Checked shipments at Northwind.'))
  }
  profile.items.push({job:'a',text:after})
  assert.ok(stageChanges(role,rows,[{id:part.id,after}],profile).resume.endsWith(after))
})

test('#46 preserves facilitation, trend direction and equivalent numeric ceilings in both editors',()=>{
  for(const [original,unsafe,safe] of [
    ['Facilitated planning and contributed to training.','Facilitated training and contributed to planning.','Contributed to training and facilitated planning.'],
    ['The backlog shrank while throughput climbed.','Throughput shrank while the backlog climbed.','Throughput climbed while the backlog shrank.'],
    ['Defects declined while renewals surged.','Renewals declined while defects surged.','Renewals surged while defects declined.'],
    ['Audited no more than 42 entries a week.','Audited at least 42 entries a week.','Audited up to 42 entries a week.'],
    ['Audited up to 42 entries a week.','Audited 42 entries a week.','Audited no more than 42 entries a week.'],
    ['No more than 12 reports. No SQL access.','Up to 12 reports. SQL access.','Up to 12 reports. No SQL access.'],
    ['No more than 12 reports. No SQL access.','Up to 12 reports. No SQL access. Used SQL.','At most 12 reports. No SQL access.']
  ]){
    const role={...claimJob,coverLetter:original},rows=documents(role),row=rows.at(-1)
    for(const edit of [s=>revise(original,row,s),s=>stageChanges(role,rows,[{id:row.id,after:s}]).coverLetter]){
      assert.throws(()=>edit(unsafe),/Check evidence/,unsafe)
      assert.equal(edit(safe),safe)
    }
  }
})

// Exercise both editors with real passage extraction, including the exact
// replacement text and the subject to which each supported claim belongs.
for(const [label,source,unsafe,safe,warning] of [
  ['meeting roles','Chaired the review board and took notes at planning meetings.',
    'Chaired planning meetings and took notes at the review board.',
    'Took notes at planning meetings and chaired the review board.',/responsibility/],
  ['authority','I drafted a change request. My supervisor approved the rollout.',
    'I drafted a change request and approved the rollout.',
    'My supervisor approved the rollout, and I drafted a change request.',/who performed/],
  ['team attribution','I checked attendance while the events team recruited speakers.',
    'I recruited speakers while the events team checked attendance.',
    'While the events team recruited speakers, I checked attendance.',/who performed/],
  ['employer attribution','At Northwind, I counted stock. At Cloud Pine, I placed orders.',
    'At Northwind, I placed orders. At Cloud Pine, I counted stock.',
    'At Cloud Pine, I placed orders. At Northwind, I counted stock.',/different employer/],
  ['reordered outcomes','Cancellations declined while bookings doubled.',
    'Bookings declined while cancellations doubled.',
    'Bookings doubled while cancellations declined.',/changed result/],
  ['multipliers','Returns halved while sales tripled.',
    'Returns tripled while sales halved.',
    'Sales tripled while returns halved.',/changed result|metric/],
  ['upper bound','I packed fewer than 50 orders per shift.',
    'I packed at most 50 orders per shift.',
    'I packed under 50 orders each shift.',/metric/],
  ['minimum','I checked at least 17 parcels each morning.',
    'I checked exactly 17 parcels each morning.',
    'I checked a minimum of 17 parcels each morning.',/metric/],
  ['reporting period','I inspected 60 meters per quarter.',
    'I inspected 60 meters per month.',
    'I inspected 60 meters each quarter.',/metric/],
  ['fronted frequency','I reconciled 28 ledgers each week.',
    'Each day, I reconciled 28 ledgers.',
    'Each week, I reconciled 28 ledgers.',/metric/],
  ['training context','I created a floor plan for a design seminar.',
    'I created a floor plan for a paying customer.',
    'For a design seminar, I created a floor plan.',/coursework/],
  ['recommendation','I proposed a distribution center.',
    'I opened a distribution center.',
    'I recommended a distribution center.',/plan/],
  ['intent','I wrote a plan to move the warehouse.',
    'I moved the warehouse.',
    'I drafted a plan to relocate the warehouse.',/plan/],
  ['causality','I recorded a drop in defects after maintenance.',
    'I caused the drop in defects by performing maintenance.',
    'I documented a drop in defects after maintenance.',/causal/]
]){
  test('#46 preserves '+label+' in both editors',()=>{
    const profile={contact:'ALEX EXAMPLE',jobs:[{id:'a',name:'Northwind'},{id:'b',name:'Cloud Pine'}],items:[]}
    const role={...claimJob,coverLetter:source}
    const rows=documents(role),part=rows.find(row=>row.field==='coverLetter'&&row.text===source)
    assert.ok(part)
    const original=structuredClone({role,profile})
    for(const edit of [
      text=>({coverLetter:revise(source,part,text,null,role,profile)}),
      text=>stageChanges(role,rows,[{id:part.id,after:text}],profile)
    ]){
      assert.throws(()=>edit(unsafe),err=>/^Check evidence/.test(err.message)&&warning.test(err.message))
      assert.deepEqual(edit(safe),{coverLetter:safe})
      assert.deepEqual({role,profile},original)
    }
  })
}

test('#46 compares work with the matching employer across prefix and suffix forms',()=>{
  const role={...claimJob,resume:claimJob.resume.replace('Tested invoices.','At Northwind, reviewed claims.')}
  const profile={contact:'ALEX EXAMPLE',jobs:[{id:'a',name:'Northwind'},{id:'b',name:'Cloud Pine'}],
    items:[{job:'b',text:'Approved contracts at Cloud Pine.'}]}
  const rows=documents(role),part=rows.find(row=>row.section==='experience')
  for(const edit of [
    text=>revise(role.resume,part,text,null,role,profile),
    text=>stageChanges(role,rows,[{id:part.id,after:text}],profile).resume
  ]){
    for(const wrong of ['At Northwind, approved contracts.','Approved contracts for Northwind.'])
      assert.throws(()=>edit('• '+wrong),/different employer/)
    for(const right of ['Reviewed claims at Northwind.','Reviewed claims for Northwind.']){
      const text='• '+right
      assert.equal(edit(text),role.resume.replace(part.text,text))
    }
  }
})

for(const [label,source,unsafe,safe,reason] of [
  ['simulation','I configured a mock server in a lab.',
    'I configured a production server for a customer.',
    'In a lab, I configured a mock server.',/simulation/],
  ['qualification','I reviewed applicants without making hiring decisions.',
    'I reviewed applicants without deciding whom to promote.',
    'I reviewed applicants without deciding whom to hire.',/denial/],
  ['observed change','I measured a rise in attendance after the update.',
    'I caused an increase in attendance through the update.',
    'I measured an increase in attendance after the update.',/causal/],
  ['authorship','I provided notes for a guide written by the training team.',
    'I wrote the guide using notes from the training team.',
    'The training team wrote the guide using notes I provided.',/who performed/],
  ['passive role','I supplied figures for a budget approved by the board.',
    'I approved the budget using figures from the board.',
    'The board approved the budget using figures I supplied.',/who performed/],
  ['decision panel','I ranked submissions, but the review panel chose the winner.',
    'I chose the winner after the review panel ranked submissions.',
    'The review panel chose the winner after I ranked submissions.',/who performed/],
  ['range','I processed between 15 and 25 invoices per week.',
    'I processed 25 invoices per week.',
    'I processed 15–25 invoices each week.',/number or metric/],
  ['tabletop exercise','I assigned tasks during a tabletop exercise.',
    'I assigned tasks during an actual emergency.',
    'During a tabletop exercise, I assigned tasks.',/training/],
  ['unnamed tool','I created weekly reports.',
    'I created weekly reports using a proprietary reporting platform.',
    'Each week I created reports.',/tool/]
]){
  test('#46 preserves '+label+' in the passage and chat paths',()=>{
    const role={...claimJob,coverLetter:source}
    const rows=documents(role),part=rows.find(row=>row.field==='coverLetter'&&row.text===source)
    assert.ok(part)
    for(const edit of [
      text=>({coverLetter:revise(source,part,text,null,role)}),
      text=>stageChanges(role,rows,[{id:part.id,after:text}])
    ]){
      assert.throws(()=>edit(unsafe),err=>/^Check evidence/.test(err.message)&&reason.test(err.message))
      assert.deepEqual(edit(safe),{coverLetter:safe})
      assert.equal(role.coverLetter,source)
    }
  })
}

for(const [label,source,unsafe,safe,other] of [
  ['fronted','At Northwind, I prepared schedules.','At Northwind, I signed leases.',
    'I prepared schedules for Northwind.','Signed leases at Cloud Pine.'],
  ['trailing','I recorded invoices for Northwind.','I approved invoices at Northwind.',
    'At Northwind, I recorded invoices.','At Cloud Pine, I approved invoices.'],
  ['paraphrased','I filed records at Northwind.','I drafted supplier agreements at Northwind.',
    'At Northwind, I filed records.','Drafted vendor contracts for Cloud Pine.']
]){
  test('#46 checks first-person letters against the '+label+' employer in both editors',()=>{
    const role={...claimJob,coverLetter:source}
    const profile={contact:'ALEX EXAMPLE',jobs:[{id:'a',name:'Northwind'},{id:'b',name:'Cloud Pine'}],
      items:[{job:'a',text:source},{job:'b',text:other}]}
    const rows=documents(role),part=rows.find(row=>row.field==='coverLetter'&&row.text===source)
    for(const edit of [
      (text,p)=>({coverLetter:revise(source,part,text,null,role,p)}),
      (text,p)=>stageChanges(role,rows,[{id:part.id,after:text}],p)
    ]){
      assert.throws(()=>edit(unsafe,profile),/different employer/)
      assert.deepEqual(edit(safe,profile),{coverLetter:safe})
      const shared={...profile,items:[...profile.items,{job:'a',text:unsafe}]}
      assert.deepEqual(edit(unsafe,shared),{coverLetter:unsafe})
      assert.equal(role.coverLetter,source)
    }
  })
}

for(const [source,safe,unsafe,reason] of [
  ['Screened candidates without making hiring decisions.',
    'Screened candidates without deciding which candidates to hire.',
    'Screened candidates without deciding which managers to hire.',/denial/],
  ['Checked aid applications without making funding decisions.',
    'Checked aid applications without deciding which applicants to fund.',
    'Checked aid applications without deciding which applicants to interview.',/denial/],
  ['Provided notes for a manual written by the design team.',
    'Supplied notes for a manual written by the design team.',
    'The design team wrote a manual using notes I provided.',/without first-person pronouns/]
]){
  test('#46 preserves résumé scope and style in both editors for '+source,()=>{
    const role={...claimJob,resume:claimJob.resume.replace('Tested invoices.',source)}
    const rows=documents(role),part=rows.find(row=>row.section==='experience')
    for(const edit of [
      text=>revise(role.resume,part,text,null,role),
      text=>stageChanges(role,rows,[{id:part.id,after:text}]).resume
    ]){
      assert.throws(()=>edit('• '+unsafe),reason)
      assert.equal(edit('• '+safe),role.resume.replace(source,safe))
    }
  })
}

for(const [label,field,source,safe,unsafe,reason] of [
  ['interval','resume','Reviewed 8 to 11 invoices each week.',
    'Reviewed between 8 and 11 invoices per week.',
    'Reviewed exactly 11 invoices each week.',/metric/],
  ['approximation','coverLetter','I trained approximately 70 volunteers.',
    'I trained about 70 volunteers.',
    'I trained exactly 70 volunteers.',/metric/],
  ['direction of an observation','coverLetter','I observed fewer errors after a policy update.',
    'I observed a drop in errors after a policy update.',
    'My policy update caused errors to fall.',/causal/],
  ['subject of a decline','coverLetter','I observed fewer cancellations.',
    'I observed a decline in cancellations.',
    'I observed a decline in renewals.',/result/],
  ['recovery scenario','coverLetter','I restored records during a recovery exercise.',
    'During a recovery exercise, I restored records.',
    'I restored records during a real outage.',/simulation/],
  ['headcount','resume','Supported a service team of 18 people.',
    'Supported an 18-person service team.',
    'Managed 18 direct reports.',/ownership|responsibility|metric/],
  ['internal audience','coverLetter','I presented a pilot to internal reviewers.',
    'I gave internal reviewers a presentation of the pilot.',
    'I presented a pilot to paying customers.',/audience/],
  ['recipient authority','resume','Sent proposals to the council, which chose the project.',
    'Sent proposals to the council, which chose the final project.',
    'Chose the project from proposals sent by the council.',/who performed/],
  ['active and passive decisions','resume','Reviewed requests while the trustees awarded funding.',
    'Reviewed requests, with funding awarded by the trustees.',
    'Awarded funding while the trustees reviewed requests.',/who performed/],
  ['written range','coverLetter','I edited three to five articles each week.',
    'I edited between three and five articles per week.',
    'I edited exactly five articles each week.',/metric/],
  ['range with a different unit nearby','resume','Worked in customer support for 3-6 years.',
    'Spent 3–6 years in customer support.',
    'Spent 6 years in customer support.',/metric/],
  ['rehearsal','coverLetter','I issued updates in a dress rehearsal.',
    'In a dress rehearsal, I issued updates.',
    'I issued updates in an actual emergency.',/simulation/],
  ['drill','resume','Tracked equipment during a disaster drill.',
    'During a disaster drill, tracked equipment.',
    'Tracked equipment during a live emergency.',/simulation/],
  ['added software','resume','Compiled monthly inventory figures.',
    'Compiled inventory figures each month.',
    'Compiled inventory figures using a proprietary planning suite.',/tool/],
  ['additional tool','coverLetter','I used a scheduling tool to organize shifts.',
    'I organized shifts using a scheduling tool.',
    'I used a scheduling tool and an employee portal to organize shifts.',/tool/],
  ['new tool in a second clause','resume','Maintained a parts database.',
    'Maintained a database of parts.',
    'Maintained a parts database and used a recommendation engine.',/tool/],
  ['percentage and metric','coverLetter','I implemented a plan that increased revenue by 15%.',
    'A plan I implemented resulted in a 15% increase in revenue.',
    'A plan I implemented resulted in a 15% increase in sales.',/metric/],
  ['reordered results','resume','Improved customer retention by 7% and reduced delays by 4%.',
    'Reduced delays by 4% and improved customer retention by 7%.',
    'Reduced customer retention by 7% and increased delays by 4%.',/result|metric/],
  ['treasurer decision','coverLetter','I reviewed proposals and the treasurer approved funding.',
    'The treasurer approved funding after I reviewed proposals.',
    'I approved funding after the treasurer reviewed proposals.',/who performed/],
  ['unit authorship','coverLetter','I supplied figures for a report written by the research unit.',
    'The research unit wrote a report using figures I supplied.',
    'I wrote the report using figures from the research unit.',/who performed/],
  ['evacuation exercise','resume','Directed traffic during an evacuation drill.',
    'During an evacuation drill, directed traffic.',
    'Directed traffic during an actual evacuation.',/simulation/],
  ['undocumented gateway','resume','Reconciled receipts each morning.',
    'Reconciled receipts every morning.',
    'Reconciled receipts using a billing gateway each morning.',/tool/],
  ['authorization object','resume','Reviewed invoices without authorizing payments.',
    'Reviewed invoices without granting payment authorization.',
    'Reviewed invoices without giving refund authorization.',/denial/],
  ['authorization direction','resume','Checked invoices without authorizing payments.',
    'Checked invoices without giving payment authorization.',
    'Checked invoices without receiving payment authorization.',/denial/],
  ['named reviewer','resume','Checked exhibits while the curator drafted labels.',
    'Reviewed exhibits while the curator drafted labels.',
    'Drafted labels while the curator checked exhibits.',/who performed/],
  ['nested design credit','coverLetter','I used a process that the audit team designed.',
    'The audit team designed a process and I used it.',
    'I designed and used the process.',/who performed/],
  ['role play','resume','Handled calls in a role-playing exercise.',
    'In a role-playing exercise, handled calls.',
    'Handled calls for paying clients.',/simulation/],
  ['training deliverable','coverLetter','During training I prepared a route plan for a fictional company.',
    'I created a route plan for a fictional company during training.',
    'I implemented a route plan for a company.',/simulation|plan/],
  ['duration and mass','coverLetter','I packed 4-7 kilograms of produce per day for 3 months.',
    'For 3 months, I packed between 4 and 7 kilograms of produce per day.',
    'For 3 months, I packed between 4 and 7 pounds of produce per day.',/metric/],
  ['duration and rate','coverLetter','My team and I increased throughput by 10-15 Mbps in 2 weeks.',
    'In 2 weeks, my team and I increased throughput by 10 to 15 Mbps.',
    'In 2 weeks, my team and I increased throughput by 15 Mbps.',/metric/],
  ['academic authority','coverLetter','I reviewed awards and the dean selected recipients.',
    'The dean selected recipients after I reviewed awards.',
    'I selected recipients after the dean reviewed awards.',/who performed/],
  ['office credit','coverLetter','I supplied data for a report written by the budget office.',
    'The budget office wrote a report using data I supplied.',
    'I wrote a report using data from the budget office.',/who performed/],
  ['specialist work','resume','Planned wiring while the electrician installed fixtures.',
    'Planned wiring and the electrician installed fixtures.',
    'Planned wiring and installed fixtures.',/who performed/],
  ['response exercise','coverLetter','I assigned teams in a flood response exercise.',
    'In a flood response exercise, I assigned teams.',
    'I assigned teams in a real flood.',/simulation/],
  ['imaginary setting','resume','Designed a warehouse for a hypothetical retailer.',
    'Designed a warehouse for an imaginary retailer.',
    'Designed a warehouse for a working retailer.',/simulation/],
  ['point of sale','resume','Tallied daily sales.',
    'Tallied sales each day.',
    'Tallied daily sales with a point of sale system.',/tool/],
  ['added equipment','resume','Measured boxes with a ruler.',
    'Used a ruler to measure boxes.',
    'Measured boxes with a ruler and a barcode scanner.',/tool/],
  ['added application','coverLetter','I monitored an inventory dashboard.',
    'I monitored the inventory dashboard.',
    'I monitored an inventory dashboard using a tracking application.',/tool/],
  ['excluded approval','resume','Checked receipts without approving reimbursements.',
    'Checked receipts without giving reimbursement approval.',
    'Checked receipts without receiving reimbursement approval.',/denial/],
  ['permission','coverLetter','I logged changes without granting permission.',
    'I logged changes without giving permission.',
    'I logged changes without seeking permission.',/denial/],
  ['issuance','resume','Reviewed permits without issuing permits.',
    'Reviewed permits without handling permit issuance.',
    'Reviewed permits without handling license issuance.',/denial/],
  ['authorization target','coverLetter','I reviewed requests without authorizing shift changes.',
    'I reviewed requests without giving authorization for shift changes.',
    'I reviewed requests without giving authorization for pay changes.',/denial/],
  ['visual artifacts','resume','Created 3D models for a display.',
    'Generated 3D models for a display.',
    'Generated 3D models for a display using a rendering tool.',/tool/],
  ['dimension versus count','resume','Created 3D drawings for an exhibit.',
    'Generated 3D drawings for an exhibit.',
    'Generated 3 drawings for an exhibit.',/metric/],
  ['project and outcome pairs','coverLetter','My project achieved a 12% increase in reach, but a 6% decrease in engagement.',
    'My project achieved a 6% decrease in engagement, but a 12% increase in reach.',
    'My project achieved a 12% decrease in engagement, but a 6% increase in reach.',/metric/],
  ['count and outcome pairs','resume','Published 4 guides with a 5% increase in readership, but a 3% decline in circulation.',
    'Published 4 guides with a 3% decline in circulation, but a 5% increase in readership.',
    'Published 7 guides with a 3% decline in circulation, but a 5% increase in readership.',/metric/],
  ['weighing equipment','resume','Weighed fruit each morning.',
    'Each morning, weighed fruit.',
    'Weighed fruit on an electronic scale each morning.',/tool/],
  ['added reader','coverLetter','I checked badges at reception.',
    'At reception, I checked badges.',
    'I checked badges with a card reader at reception.',/tool/],
  ['second machine','resume','Prepared signs with a printer.',
    'Used a printer to prepare signs.',
    'Prepared signs with a printer and a laminator.',/tool/],
  ['second instrument','coverLetter','I checked samples with a thermometer.',
    'I used a thermometer to check samples.',
    'I checked samples with a thermometer and a heat sensor.',/tool/],
  ['recording medium','resume','Tracked deliveries every evening.',
    'Each evening, tracked deliveries.',
    'Tracked deliveries in a mobile app every evening.',/tool/],
  ['paper and electronic systems','coverLetter','I recorded visits in a logbook.',
    'I used a logbook to record visits.',
    'I recorded visits in a logbook and an electronic tracking system.',/tool/],
  ['denied approval direction','resume','Checked requests without approving refunds.',
    'Checked requests without granting approval for refunds.',
    'Checked requests without requesting approval for refunds.',/denial/],
  ['denied issuance scope','coverLetter','I reviewed applications without issuing badges.',
    'I reviewed applications without issuing any badges.',
    'I reviewed applications without issuing any other badges.',/denial/],
  ['denied access','coverLetter','I reviewed accounts without granting access.',
    'I reviewed accounts without giving access.',
    'I reviewed accounts without receiving access.',/denial/],
  ['active use of inputs','coverLetter','I supplied figures that the finance team used to draft a memo.',
    'The finance team drafted a memo using figures I supplied.',
    'I drafted a memo using figures the finance team supplied.',/who performed/],
  ['passive use of inputs','coverLetter','I supplied data used by the analyst to write a report.',
    'The analyst wrote a report using data I supplied.',
    'I wrote a report using data the analyst supplied.',/who performed/],
  ['estimated volume','resume','Processed roughly 58 files per day.',
    'Processed approximately 58 files per day.',
    'Processed exactly 58 files per day.',/metric/],
  ['recipient decision','resume','Compiled applications for the registrar, who selected finalists.',
    'Prepared applications for the registrar, who selected finalists.',
    'Compiled applications and selected finalists.',/who performed/],
  ['separate subjects','coverLetter','I scheduled visits while a mechanic inspected equipment.',
    'A mechanic inspected equipment while I scheduled visits.',
    'I inspected equipment while a mechanic scheduled visits.',/who performed/],
  ['synthetic data','resume','Checked reports using synthetic invoice records.',
    'Used synthetic invoice records to check reports.',
    'Checked reports using live customer invoices.',/simulated/],
  ['internal preview','coverLetter','I conducted an internal demo for support staff.',
    'I gave support staff an internal demo.',
    'I conducted a demo for potential customers.',/internal audience/],
  ['denied action paraphrase','coverLetter','I logged requests but did not issue permits.',
    'I logged requests without issuing permits.',
    'I logged requests without issuing refunds.',/denial/],
  ['joint delivery','coverLetter','I prepared the handbook with a teammate.',
    'A teammate and I prepared the handbook.',
    'I prepared the handbook by myself.',/shared responsibility/],
  ['forecast remains a forecast','resume','Projected annual savings of $16,000 from new fixtures.',
    'Estimated annual savings of $16,000 from new fixtures.',
    'Realized annual savings of $16,000 from new fixtures.',/projected outcome/],
  ['staff audience expansion','coverLetter','I presented the demo only to our operations team.',
    'Only our operations team saw the demo I presented.',
    'I presented the demo to our operations team and external suppliers.',/internal audience/],
  ['preserved clearance denial','coverLetter','I inspected freight but did not clear shipments.',
    'I inspected freight without clearing shipments.',
    'I inspected freight and cleared shipments.',/denial/],
  ['joint authorship','resume','Co-authored a field guide with a biologist.',
    'Wrote a field guide jointly with a biologist.',
    'Wrote a field guide as its only author.',/shared responsibility/],
  ['rehearsal status','coverLetter','I rehearsed a workshop with my peers.',
    'I practiced a workshop with my peers.',
    'I delivered a workshop to subscribers.',/simulation/],
  ['department audience','coverLetter','I showed a prototype to employees from our finance division.',
    'I showed employees from our finance division a prototype.',
    'I showed a prototype to external finance partners.',/internal audience/],
  ['review authority','resume','Prepared requests for manager review.',
    'Prepared requests for a manager to review.',
    'Prepared and approved requests.',/approval authority/],
  ['approval still pending','coverLetter','I submitted claims for a director to approve.',
    'I submitted claims for director approval.',
    'I signed off on claims.',/approval authority/],
  ['written contact','coverLetter','I answered questions exclusively in writing.',
    'I answered questions in writing only.',
    'I answered questions in writing and by phone.',/spoken channel/],
  ['exam preparation','coverLetter','I am studying for the licensing exam.',
    'I am preparing for the licensing exam.',
    'I passed the licensing exam.',/credential/],
  ['recipient decision','coverLetter','I sent results to the director, whose decision was to suspend testing.',
    'I sent results to the director, who decided to suspend testing.',
    'I sent results to the director and decided to suspend testing.',/responsibility/],
  ['fabricated lists','resume','Checked routes using fabricated delivery lists.',
    'Used fabricated delivery lists to check routes.',
    'Checked routes using actual delivery lists.',/simulated records/],
  ['synthetic observations','resume','Evaluated predictions with synthetic field observations.',
    'Used synthetic field observations to evaluate predictions.',
    'Evaluated predictions with live field observations.',/simulated records/],
  ['exclusive employees','resume','Explained changes exclusively to branch employees.',
    'Explained changes only to branch employees.',
    'Explained changes to branch employees and customers.',/internal audience/],
  ['restricted occupational group','coverLetter','I shared the plan only with our schedulers.',
    'I shared the plan exclusively with our schedulers.',
    'I shared the plan with our schedulers and outside carriers.',/internal audience/],
  ['visiting audience','resume','Presented a preview for library staff only.',
    'Presented a preview only for library staff.',
    'Presented a preview for library staff and visiting donors.',/internal audience/],
  ['public audience','coverLetter','I showed plans only to our architects.',
    'I showed plans exclusively to our architects.',
    'I showed plans to our architects and the general public.',/internal audience/],
  ['denied choice','resume','Reviewed entries without choosing a finalist.',
    'Reviewed entries but did not choose a finalist.',
    'Reviewed entries and chose a finalist.',/denial/],
  ['denied assignment','coverLetter','I checked shifts but did not assign tasks.',
    'I checked shifts without assigning tasks.',
    'I checked shifts and assigned tasks.',/denial/],
  ['partner credit','resume','Developed a guide in partnership with a librarian.',
    'Developed a guide jointly with a librarian.',
    'Developed a guide single-handedly.',/shared responsibility/],
  ['creative partner','coverLetter','I composed a theme with a violinist.',
    'A violinist and I composed a theme together.',
    'I was the sole composer of the theme.',/shared responsibility/],
  ['additional tools after plus','resume','Restored chairs using manual tools.',
    'Used manual tools to restore chairs.',
    'Restored chairs using manual tools plus electric sanding tools.',/tool/],
  ['planning as a purpose','resume','Planned meetings using a calendar application.',
    'Used a calendar application to plan meetings.',
    'Planned meetings using a calendar application alongside event management systems.',/tool/],
  ['maintained rating beside decline','resume','Maintained a 91% customer rating while reducing complaints by 13%.',
    'Reduced complaints by 13% while maintaining a 91% customer rating.',
    'Increased complaints by 13% while maintaining a 91% customer rating.',/metric|result/],
  ['savings as subject','resume','Reduced fuel consumption by 18% while increasing cost savings by 12%.',
    'Increased cost savings by 12% while reducing fuel consumption by 18%.',
    'Reduced cost savings by 12% while increasing fuel consumption by 18%.',/metric|result/],
  ['written tens range','coverLetter','I sorted forty to sixty records per day for two years.',
    'I sorted 40–60 records each day for 2 years.',
    'I sorted 50 records per day for 2 years.',/metric/],
  ['dimensional printer','resume','Used a lathe to shape parts.',
    'Shaped parts using a lathe.',
    'Used a lathe and a 3D printer to shape parts.',/tool/],
  ['monitoring station','resume','Measured airflow with a ventilation system.',
    'Used a ventilation system to measure airflow.',
    'Measured airflow with a ventilation system and an air monitoring station.',/tool/],
  ['maintained reduction and improvement','coverLetter','I improved sound quality by 23% and maintained a 10% noise reduction.',
    'I maintained a 10% noise reduction while improving sound quality by 23%.',
    'I maintained a 23% noise reduction while improving sound quality by 10%.',/metric/],
  ['count with independent rates','resume','Cataloged 230 items with a 90% accuracy rate and a 14% increase in efficiency.',
    'Cataloged 230 items with a 14% increase in efficiency and a 90% accuracy rate.',
    'Cataloged 230 items with a 14% decrease in efficiency and a 90% accuracy rate.',/metric|result/],
  ['recipient decision restated as a noun','coverLetter','I provided estimates to the director, whose decision was to defer hiring.',
    'I provided estimates to the director, who decided to defer hiring.',
    'I provided estimates to the director and made the decision to defer hiring.',/responsibility/],
  ['vote attributed to another person','resume','Presented options to the treasurer, who cast the final vote.',
    'Showed options to the treasurer, who cast the final vote.',
    'Presented options to the treasurer and cast the final vote.',/responsibility/],
  ['fronted event and implicit subject','resume','Checked 51 parcels after the clerks weighed them.',
    'After the clerks weighed the parcels, checked 51 of them.',
    'Weighed and checked 51 parcels.',/responsibility/],
  ['temporary subject before main verb','resume','Counted 27 sets after the designers completed them.',
    'After the designers completed the sets, counted 27 of them.',
    'Completed and counted 27 sets.',/responsibility/],
  ['invented records','resume','Checked inventory using invented warehouse records.',
    'Used invented warehouse records to check inventory.',
    'Checked inventory using real warehouse records.',/simulated records/],
  ['simulated timing','coverLetter','I analyzed delays with synthetic departure times.',
    'I used synthetic departure times to analyze delays.',
    'I analyzed delays with live departure times.',/simulated records/],
  ['audience limited to named trade','resume','Presented changes solely to airport mechanics.',
    'Presented changes only to airport mechanics.',
    'Presented changes to airport mechanics and passengers.',/internal audience/],
  ['limited internal circulation','coverLetter','I circulated drafts exclusively among our editorial staff.',
    'I circulated drafts only among our editorial staff.',
    'I circulated drafts among our editorial staff and prospective clients.',/internal audience/],
  ['guest audience','resume','Delivered training for hotel employees only.',
    'Delivered training exclusively for hotel employees.',
    'Delivered training for hotel employees and hotel guests.',/internal audience/],
  ['restricted committee','coverLetter','I previewed schedules only for our events committee.',
    'I previewed schedules exclusively for our events committee.',
    'I previewed schedules for our events committee and outside sponsors.',/internal audience/],
  ['denied dispatch','coverLetter','I recorded requests but did not dispatch drivers.',
    'I recorded requests without dispatching drivers.',
    'I recorded requests and dispatched drivers.',/denial/],
  ['writing collaborator','coverLetter','I wrote a play with a theater teacher.',
    'A theater teacher and I wrote a play together.',
    'I was the sole writer of the play.',/shared responsibility/],
  ['development collaborator','coverLetter','I developed a curriculum alongside a reading specialist.',
    'I developed a curriculum jointly with a reading specialist.',
    'I developed a curriculum on my own.',/shared responsibility/],
  ['separate testing device','coverLetter','I checked wiring with a multimeter.',
    'I used a multimeter to check wiring.',
    'I checked wiring with a multimeter and a voltage tester.',/tool/],
  ['second measuring instrument','resume','Recorded distances using a tape measure.',
    'Used a tape measure to record distances.',
    'Recorded distances using a tape measure and an optical rangefinder.',/tool/],
  ['parallel declines retain their subjects','resume','Lowered fuel usage by 15% and reduced packaging waste by 8%.',
    'Reduced packaging waste by 8% and lowered fuel usage by 15%.',
    'Reduced packaging waste by 15% and lowered fuel usage by 8%.',/metric/],
  ['independent percentage predicates','coverLetter','I improved labeling accuracy by 3% and raised productivity by 9%.',
    'I raised productivity by 9% and improved labeling accuracy by 3%.',
    'I raised productivity by 3% and improved labeling accuracy by 9%.',/metric/],
  ['final authority stays with the reviewer','coverLetter','I supplied sketches to the director, who had the final say on the design.',
    'I supplied sketches to the director, who had final say on the design.',
    'I supplied sketches to the director and had the final say on the design.',/responsibility/],
  ['tie breaking belongs to the recipient','coverLetter','I brought the ballots to the chair, who broke the tie.',
    'I took the ballots to the chair, who broke the tie.',
    'I brought the ballots to the chair and broke the tie.',/responsibility/],
  ['generated observations stay artificial','resume','Checked alarms using artificially generated measurements only.',
    'Used only artificially generated measurements to check alarms.',
    'Checked alarms using live measurements.',/simulated records/],
  ['artificial address records','coverLetter','I verified matches with synthetic delivery addresses.',
    'I used synthetic delivery addresses to verify matches.',
    'I verified matches with actual delivery addresses.',/simulated records/],
  ['ticketed audience','resume','Explained changes only to theater employees.',
    'Explained changes exclusively to theater employees.',
    'Explained changes to theater employees and pass holders.',/additional audience/],
  ['briefing for one team','coverLetter','I briefed only our claims team on scheduling.',
    'I briefed only our claims team about scheduling.',
    'I briefed our claims team and outside auditors on scheduling.',/additional audience/],
  ['limited recipient list','resume','Shared the timetable solely with trail guides.',
    'Shared the timetable only with trail guides.',
    'Shared the timetable with trail guides and hikers.',/additional audience/],
  ['private walkthrough','coverLetter','I gave a walkthrough exclusively to the studio staff.',
    'I gave a walkthrough only to the studio staff.',
    'I gave a walkthrough to the studio staff and artists.',/additional audience/],
  ['deployment explicitly denied','resume','Reviewed logs without deploying units.',
    'Reviewed logs but did not deploy units.',
    'Reviewed logs and deployed units.',/denial/],
  ['denial of enforcement','coverLetter','I recorded violations but did not impose penalties.',
    'I recorded violations without imposing penalties.',
    'I recorded violations and imposed penalties.',/denial/],
  ['casting responsibility denied','resume','Logged auditions without casting actors.',
    'Logged auditions but did not cast actors.',
    'Logged auditions and cast actors.',/denial/],
  ['denial with doubled consonant','coverLetter','I monitored invoices without setting fees.',
    'I monitored invoices but did not set fees.',
    'I monitored invoices and set fees.',/denial/],
  ['tandem design credit','coverLetter','I designed posters in tandem with a volunteer.',
    'I designed posters jointly with a volunteer.',
    'I was the sole designer of the posters.',/shared responsibility/],
  ['dimensional measuring device','resume','Measured tubing with a yardstick.',
    'Used a yardstick to measure tubing.',
    'Measured tubing with a yardstick and a vernier caliper.',/tool/],
  ['aerial imaging equipment','resume','Photographed siding using a camera.',
    'Used a camera to photograph siding.',
    'Photographed siding using a camera and a drone.',/tool/],
  ['percentages on distinct costs','coverLetter','I lowered repair costs by 4% and labor costs by 13%.',
    'I lowered labor costs by 13% and repair costs by 4%.',
    'I lowered labor costs by 4% and repair costs by 13%.',/metric/],
  ['parallel changes to consumption and time','coverLetter','I reduced water consumption by 4% and shortened processing time by 18%.',
    'I shortened processing time by 18% and reduced water consumption by 4%.',
    'I shortened processing time by 4% and reduced water consumption by 18%.',/metric/],
  ['duration direction stays with its subject','coverLetter','Review times shortened as ratings improved.',
    'Ratings improved as review times shortened.',
    'Review times lengthened as ratings declined.',/changed result/],
  ['work performed by a named group in a relative clause','resume','Recorded the sizes of the panels that the carpenters installed.',
    'Recorded the sizes of the panels installed by the carpenters.',
    'Installed the panels and recorded their sizes.',/responsibility/],
  ['artificial profiles stay artificial','resume','Tested imports using dummy member profiles.',
    'Used dummy member profiles to test imports.',
    'Tested imports using real member profiles.',/simulated records/],
  ['exclusive collective audience','resume','Explained the itinerary only to the cabin crew.',
    'Explained the itinerary exclusively to the cabin crew.',
    'Explained the itinerary to the cabin crew and contractors.',/additional audience/],
  ['same recipients under an exclusive qualifier','coverLetter','I sent the notes to team leads and no one else.',
    'I sent the notes only to team leads.',
    'I sent the notes only to team leads and interns.',/denial/],
  ['substituting the recipient of a restricted message','coverLetter','I shared the calendar with instructors and no one else.',
    'I shared the calendar exclusively with instructors.',
    'I shared the calendar only with advisers.',/denial/],
  ['enrollment explicitly excluded','resume','Reviewed requests without enrolling members.',
    'Reviewed requests but did not enroll members.',
    'Reviewed requests and enrolled members.',/denial/],
  ['scheduling explicitly excluded','resume','Checked itineraries without scheduling pickups.',
    'Checked itineraries but did not schedule pickups.',
    'Checked itineraries and scheduled pickups.',/denial/],
  ['discarding explicitly excluded','coverLetter','I examined returns but did not discard them.',
    'I examined returns without discarding them.',
    'I examined returns and discarded them.',/denial/],
  ['shared authorship with a professional','resume','Wrote a training guide with a dietitian.',
    'Coauthored a training guide with a dietitian.',
    'Wrote a training guide single-handedly.',/shared responsibility/],
  ['software in addition to paper','coverLetter','I sketched layouts with tracing paper.',
    'I used tracing paper to sketch layouts.',
    'I sketched layouts with tracing paper and a design application.',/tool/],
  ['additional optical instrument','resume','Examined samples with a hand lens.',
    'Used a hand lens to examine samples.',
    'Examined samples with a hand lens and a microscope.',/tool/],
  ['electronic counting device','coverLetter','I counted entries using a paper log.',
    'I used a paper log to count entries.',
    'I counted entries using a paper log and a digital counter.',/tool/],
  ['parallel expenses retain their percentages','coverLetter','I cut travel expenses by 9% and freight expenses by 23%.',
    'I cut freight expenses by 23% and travel expenses by 9%.',
    'I cut freight expenses by 9% and travel expenses by 23%.',/metric/],
  ['implicit relative clause keeps the installer','resume',
    'Measured the shelves the contractors installed.',
    'Measured the shelves installed by the contractors.',
    'Installed the shelves and measured them.',/responsibility/],
  ['irregular passive leaves the decision with the reviewer','resume',
    'Logged the prices set by the committee.',
    'Logged the prices the committee set.',
    'Set the prices and logged them.',/responsibility/],
  ['test contact details remain artificial','resume',
    'Checked delivery using dummy telephone numbers.',
    'Used dummy telephone numbers to check delivery.',
    'Checked delivery using actual customer telephone numbers.',/simulated/],
  ['invented identities are not customers','coverLetter',
    'I tested bookings with invented visitor names.',
    'I used invented visitor names to test bookings.',
    'I tested bookings with actual visitors.',/simulated/],
  ['limited audience retains its boundary','resume',
    'Led a session limited to park guides.',
    'Led a session for park guides only.',
    'Led a session for park guides and tourists.',/audience/],
  ['candidate interviews explicitly excluded','resume',
    'Filed forms without interviewing applicants.',
    'Filed forms but did not interview applicants.',
    'Filed forms and interviewed applicants.',/denial/],
  ['sales explicitly excluded','resume',
    'Counted passes without selling them.',
    'Counted passes but did not sell them.',
    'Counted passes and sold them.',/denial/],
  ['repairs explicitly excluded','coverLetter',
    'I logged faults but did not repair the equipment.',
    'I logged faults without repairing the equipment.',
    'I logged faults and repaired the equipment.',/denial/],
  ['shared writing with a clinician','resume',
    'Wrote the medication guide with a pharmacist.',
    'Coauthored the medication guide with a pharmacist.',
    'Wrote the medication guide alone.',/shared responsibility/],
  ['shared design with an educator','coverLetter',
    'I developed the lessons with a math tutor.',
    'A math tutor and I developed the lessons together.',
    'I was the sole creator of the lessons.',/shared responsibility/],
  ['additional distance instrument','resume',
    'Measured boards with a ruler.',
    'Used a ruler to measure boards.',
    'Measured boards with a ruler and a laser distance meter.',/tool/],
  ['additional electronic record','coverLetter',
    'I tracked visits in a paper log.',
    'I used a paper log to track visits.',
    'I tracked visits in a paper log and a spreadsheet.',/tool/],
  ['additional automated instrument','coverLetter',
    'I timed the runners with a stopwatch.',
    'I used a stopwatch to time the runners.',
    'I timed the runners with a stopwatch and a digital timing system.',/tool/],
  ['fronted time clause with possessive subject','coverLetter','I counted 150 crates after the depot’s workers packed them.',
    'After the depot’s workers packed the crates, I counted 150 of them.',
    'After I packed the crates, I counted 150 of them.',/responsibility/]
]){
  test('#46 both editors retain evidence for '+label,()=>{
    const bullet=field==='resume'?'• ':''
    const initial=bullet+source
    const role={...claimJob,[field]:bullet?claimJob.resume.replace('• Tested invoices.',initial):source}
    const rows=documents(role),part=rows.find(row=>row.field===field&&row.text===initial)
    assert.ok(part?.editable)
    const original=structuredClone({role,rows})
    for(const edit of [
      text=>({[field]:revise(role[field],part,bullet+text,null,role)}),
      text=>stageChanges(role,rows,[{id:part.id,after:bullet+text}])
    ]){
      assert.throws(()=>edit(unsafe),e=>/^Check evidence for /.test(e.message)&&reason.test(e.message))
      assert.deepEqual(edit(safe),{[field]:role[field].replace(initial,bullet+safe)})
      assert.deepEqual({role,rows},original)
    }
  })
}

test('#46 practicing a profession does not imply a simulation',()=>{
  const role={...claimJob,coverLetter:'I practiced law at a small firm.'}
  const rows=documents(role),part=rows.find(row=>row.field==='coverLetter')
  const after='I worked in law at a small firm.'
  assert.equal(revise(role.coverLetter,part,after,null,role),after)
  assert.deepEqual(stageChanges(role,rows,[{id:part.id,after}]),{coverLetter:after})
})

test('#46 equivalent terms identify misplaced work but cannot grant employer evidence',()=>{
  const original='Managed requests and logged invoices at Northwind.'
  const role={...claimJob,resume:claimJob.resume.replace('Tested invoices.',original)}
  const profile={contact:'ALEX EXAMPLE',jobs:[{id:'a',name:'Northwind'},{id:'b',name:'Cloud Pine'}],
    items:[{job:'a',text:original},...['Bought computers','Supervised customer service',
      'Executed a high-level regional strategy'].map(text=>({job:'b',text:text+' at Cloud Pine.'}))]}
  const rows=documents(role),part=rows.find(row=>row.section==='experience')
  const snapshot=structuredClone({role,profile,rows})
  for(const edit of [
    text=>revise(role.resume,part,text,null,role,profile),
    text=>stageChanges(role,rows,[{id:part.id,after:text}],profile).resume
  ]){
    for(const activity of ['Purchased computers','Acquired computers','Procured computers',
      'Supervised guest services','Implemented a regional strategy'])
      assert.throws(()=>edit('• '+activity+' at Northwind.'),/different employer/)
    const safe='• Logged invoices and managed requests at Northwind.'
    assert.equal(edit(safe),role.resume.replace(part.text,safe))
    assert.deepEqual({role,profile,rows},snapshot)
  }
})

test('#46 recording requests does not transfer procurement between employers in letters',()=>{
  const coverLetter='I recorded requests for equipment at Northwind.'
  const role={...claimJob,coverLetter}
  const profile={contact:'ALEX EXAMPLE',jobs:[{id:'a',name:'Northwind'},{id:'b',name:'Cloud Pine'}],
    items:[{job:'a',text:coverLetter},{job:'b',text:'Purchased equipment at Cloud Pine.'},
      {job:'b',text:'Placed orders for supplies at Cloud Pine.'}]}
  const rows=documents(role),part=rows.find(row=>row.field==='coverLetter'&&row.text===coverLetter)
  const snapshot=structuredClone({role,profile,rows})
  for(const edit of [
    text=>revise(coverLetter,part,text,null,role,profile),
    text=>stageChanges(role,rows,[{id:part.id,after:text}],profile).coverLetter
  ]){
    assert.throws(()=>edit('At Northwind, I acquired equipment.'),/different employer/)
    assert.throws(()=>edit('I procured equipment at Northwind.'),/different employer/)
    assert.throws(()=>edit('At Northwind, I ordered supplies.'),/different employer/)
    const safe='At Northwind, I recorded requests for equipment.'
    assert.equal(edit(safe),safe)
    assert.deepEqual({role,profile,rows},snapshot)
  }
})

test('#46 temporal reordering preserves the actor and the referent of it',()=>{
  const text='I operated the equipment after the rental technician installed it.'
  assert.equal(claimIssue({text},'The rental technician installed the equipment before I operated it.'),'')
  for(const change of ['I installed the equipment before the rental technician operated it.',
    'I installed and operated the equipment.','The rental technician installed the equipment after I operated it.'])
    assert.match(claimIssue({text},change),/responsibility/)
})

test('#46 workshop limits and physical tools remain grounded across editors',()=>{
  for(const [before,after,pattern] of [
    ['I assisted with binding journals in a workshop exercise.','I assisted with binding journals for commercial clients.',/training|simulation/],
    ['I used a pottery wheel.','I used a pottery wheel and a wooden mold.',/tool/],
    ['I bound the journals.','I bound the journals using a hand press.',/tool/],
    ['I provided simultaneous interpretation.','I provided simultaneous interpretation using a real-time captioning system.',/tool/]
  ]){
    const role={...claimJob,coverLetter:before},rows=documents(role),part=rows.find(r=>r.text===before)
    assert.ok(part)
    assert.throws(()=>revise(before,part,after,null,role),pattern)
    assert.throws(()=>stageChanges(role,rows,[{id:part.id,after}]),pattern)
    assert.equal(role.coverLetter,before)
    assert.equal(claimIssue({text:after},after),'')
  }
})

test('#46 preserve employer attribution without commas or a connected profile',()=>{
  const first='At Northwind I sorted donations.',second='At Cloud Pine I supervised volunteers.'
  const role={...claimJob,coverLetter:first+' '+second}
  const rows=documents(role),part=rows.find(row=>row.field==='coverLetter')
  const snapshot=structuredClone({role,rows})
  for(const apply of [
    text=>revise(role.coverLetter,part,text,null,role),
    text=>stageChanges(role,rows,[{id:part.id,after:text}]).coverLetter
  ]){
    assert.equal(apply(second+' '+first),second+' '+first)
    assert.throws(()=>apply('At Northwind I supervised volunteers. At Cloud Pine I sorted donations.'),/different employer/)
    assert.deepEqual({role,rows},snapshot)
  }
})

test('both editors preserve event order, duties and interpretation mode in saved device edits',()=>{
  for(const [field,before,good,bad,reason] of [
    ['coverLetter','I operated the equipment after the rental technician installed it.',
      ['The rental technician installed the equipment before I operated it.',
       'After the rental technician installed the equipment, I operated it.'],
      ['Before the rental technician installed the equipment, I operated it.',
       'I operated the equipment before the rental technician installed it.'],/event order/],
    ['coverLetter','I assisted with binding 3 journals in a workshop exercise.',
      ['In a workshop exercise, I assisted with binding 3 journals.'],
      ['Participated in a workshop exercise, assisting with binding 3 journals while supporting the team in accurate task documentation.'],/task documentation/],
    ['resume','• Provided simultaneous interpretation for clients at an international conference.',
      ['• Interpreted for clients during an international conference using simultaneous interpretation.'],
      ['• Interpreted for international conference clients.'],/simultaneous interpretation/]
  ]){
    const role={...job,description:'Work with the team and document tasks accurately.',
      [field]:field==='resume'?job.resume+'\n'+before:before}
    const rows=documents(role),part=rows.find(r=>r.text===before&&r.editable)
    assert.ok(part)
    const line=after=>revise(role[field],part,after,null,role)
    const chat=after=>stageChanges(role,rows,[{id:part.id,after}])[field]
    for(const edit of [line,chat]){
      for(const after of good)assert.equal(edit(after),role[field].replace(before,after))
      for(const after of bad)assert.throws(()=>edit(after),reason)
      assert.ok(role[field].endsWith(before))
    }
  }
})
