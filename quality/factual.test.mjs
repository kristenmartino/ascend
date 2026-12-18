import test from 'node:test'
import assert from 'node:assert/strict'
import {checkPassage,proposedOnly} from './factual.mjs'

const check=(text,limits,draft)=>checkPassage({profile:{jobs:[]},
  evidence:[{text,limits,id:'x',employer:'Fictional Works'}]},draft,['x'])

test('missing documentation is not an absolute denial, and cannot hide a second claim',()=>{
  const run=draft=>check('Reviewed delivery notes.',['No record of supervision.'],draft)
  assert.deepEqual(run('I cannot verify supervisory experience.'),{issues:[],limitations:[1]})
  assert.deepEqual(run('I never supervised staff.').issues,[1])
  assert.deepEqual(run('I cannot verify staff counts, but I managed the office.').issues,[1])
  assert.deepEqual(run('I cannot claim supervisory experience. I deployed the service.').issues,[2])
  assert.deepEqual(run('At Fictional Works, I reviewed delivery notes.').issues,[])
})
test('denied authority, sample size and environment survive a paraphrase',()=>{
  const run=draft=>check('I checked a sample of tickets in a sandbox.',['I did not authorize refunds.'],draft)
  assert.deepEqual(run('I checked a sample of tickets in a sandbox. I did not authorize refunds.').issues,[])
  for(const claim of ['I checked the entire queue.','I checked live tickets.',
    'I authorized refunds, but I did not authorize refunds.', 'I checked a sample of tickets and authorized refunds.'])
    assert.ok(run(claim).issues.length,claim)
})
test('proposals cannot smuggle in experience or results',()=>{
  assert.ok(proposedOnly('I would compare both entries and ask which one to keep.'))
  for(const history of ['We launched in June.', 'Our revenue grew 40%.', 'I have used SQL.', 'The team deployed it.', 'Sales rose 12%.'])
    assert.equal(proposedOnly('I would reconcile the totals. '+history),false)
})

test('requesting an approved document is different from granting approval',()=>{
  assert.ok(proposedOnly('I would request the approved drawing and compare it with the approved artwork.'))
  assert.equal(proposedOnly('I would request the drawing. I approved the drawing.'),false)
  assert.equal(proposedOnly('I would compare the drawing with one we approved.'),false)
})

test('a missing record, qualified negation or second denied action cannot become an achievement',()=>{
  const run=draft=>check('I edited a diagram.',[
    'I did not independently verify the data.',
    'I did not draw or change the axes.',
    'It is unknown whether I voted on the revisions.'
  ],draft)
  for(const line of ['I verified the data.', 'I edited the diagram after changing the axes.', 'I edited it without voting.'])
    assert.ok(run(line).issues.length,line)
})

test('equivalent closed bounds preserve the object, units, rate and observation window',()=>{
  const run=line=>check('I processed at least 20 and at most 40 invoices on each of five days.',[],line)
  const good='I processed no fewer than 20 and no more than 40 invoices per day over five days.'
  assert.deepEqual(run(good).issues,[])
  for(const bad of [good.replace('no more','more'),good.replace('40','41'),good.replace('per day','per month'),good.replace('five','six')])
    assert.ok(run(bad).issues.length,bad)
})
test('negative coordination needs two full separate exclusions, and the rest still gets checked',()=>{
  const limits=['I did not use the automated scanner.','I did not create the report.']
  const run=s=>check('I counted boxes by hand.',limits,s)
  assert.deepEqual(run('I neither used the automated scanner nor created the report.').issues,[])
  assert.deepEqual(run('I counted boxes by hand without using the automated scanner.').issues,[])
  for(const s of ['I counted 200 boxes without using the automated scanner.',
    'I used the automated scanner without creating the report.',
    'I neither used the automated scanner nor created the report in May.',
    'I neither used the automated scanner nor managed the report.'])
    assert.ok(run(s).issues.length,s)
})
test('simple coordinated uncertainty never includes a personal action or an employer',()=>{
  const run=s=>check('Tested workflows.',[],s)
  assert.deepEqual(run('I cannot verify laboratory and field testing experience.').limitations,[1])
  for(const s of ['I cannot verify laboratory and field testing at Fictional Works.',
    'I cannot verify sales and I led releases.','I cannot verify field testing and revenue increased.'])
    assert.deepEqual(run(s).issues,[1])
})
test('a negative credential never transfers the observed action to the applicant',()=>{
  const run=s=>check('I operated a bench saw and observed a specialist calibrate it.',
    ['I was not certified to service it.','I never calibrated the saw.'],s)
  assert.deepEqual(run('I operated the saw without a servicing certification and watched a specialist calibrate it.').issues,[])
  assert.ok(run('I calibrated the saw without a servicing certification and watched a specialist calibrate it.').issues.length)
  assert.ok(run('I operated the saw without a welding certification and watched a specialist calibrate it.').issues.length)
})
test('an explicit passive denial can be restated without changing object or timeframe',()=>{
  const run=s=>check('I recorded a simulated presentation.',['It was never shown to the public.'],s)
  assert.deepEqual(run('It was not shown publicly.').issues,[])
  assert.deepEqual(run('It was not shown publicly until June.').issues,[1])
  assert.deepEqual(run('It was not released publicly.').issues,[1])
})

test('derived rates require exact reported counts, matching order and unambiguous denominators',()=>{
  const text='Recorded 3 clicks out of 10 visits before a change and 9 out of 20 afterward.'
  const lead='I recorded'+text.slice(8)
  const run=(a,b)=>check(text,[],lead+' That was '+a+'% before and '+b+'% afterward.')
  assert.deepEqual(run(30,45).issues,[])
  assert.deepEqual(run(45,30).issues,[2])
  assert.deepEqual(run(30,46).issues,[2])
  assert.ok(check(text,[],'That was 30% before and 45% afterward.').issues.length)
  for(const altered of [text.replace('3 clicks','1.3 clicks'),text.replace('3 clicks','about 3 clicks'),
    text.replace('20 afterward','20 people afterward'),text.replace('10 visits','0 visits')])
    assert.ok(check(altered,[],'I recorded'+altered.slice(8)+' That was 30% before and 45% afterward.').issues.includes(2))
})

test('never infer comparative rank or reverse the sequence of an act by another party',()=>{
  const s='I documented the project. The group reviewed it after I left.'
  assert.ok(check(s,[],'Before my departure, the group reviewed the project.').issues.length)
  assert.deepEqual(check(s,[],'After my departure, the group reviewed the project.').issues,[])
  assert.ok(check('The committee chose a design.',[],'The committee chose the highest-rated design.').issues.length)
})

test('passive review wording has to retain the actor, complete action list and object',()=>{
  const run=s=>check('I drafted the project charter. The sponsor reviewed it and gave final approval.',
    ['I did not review or approve the charter.'],s)
  const ok='The project charter I drafted was reviewed and approved by the sponsor.'
  assert.deepEqual(run(ok).issues,[])
  for(const s of [ok.replace('sponsor','intern'),ok.replace('drafted','drafted and reviewed'),
    ok.replace('project charter','final contract'),ok.replace('reviewed and approved','signed and approved')])
    assert.ok(run(s).issues.length,s)
})
test('average rate over one session does not support a different duration, object or constant rate',()=>{
  const run=s=>check('I inspected 40 packages in two hours on one Tuesday.',[],s)
  const avg='During a two-hour Tuesday session, I inspected an average of 20 packages per hour.'
  assert.deepEqual(run(avg).issues,[])
  for(const s of [avg.replace('Tuesday','Friday'),avg.replace('20','21'),avg.replace('20','10').replace('two','four'),
    avg.replace('packages','pallets'),avg.replace('an average of ','exactly ')])assert.ok(run(s).issues.length,s)
})

test('bullet-style assertions in prose retain the shared ownership and simulation checks',()=>{
  assert.ok(check('Compiled event notes for the chair, who selected the winners.',[],
    'Compiled event notes and selected the winners.').issues.length)
  assert.ok(check('Tested the workflow on synthetic tickets.',[],
    'Tested the workflow on live customer tickets.').issues.length)
})

test('a supported summary does not grant original collection or selection credit',()=>{
  const report='I compiled the summary from counts provided by the warehouse.'
  assert.ok(check(report,['I did not gather original counts.'],'I compiled counts I collected for the warehouse.').issues.length)
  assert.deepEqual(check(report,['I did not gather original counts.'],'I compiled counts collected by the warehouse.').issues,[])
  const task='I provided attendance counts to the organizer.'
  assert.ok(check(task,['I had no role in choosing venues.'],'I provided attendance counts and helped choose venues.').issues.length)
  assert.ok(check(task,['I neither assigned seats nor supervised staff.'],'I provided counts while supervising staff.').issues.length)
})

test('a refusal or date attributed to another person cannot become a personal accomplishment',()=>{
  const s='I refused to lead the event. I wrote the agenda.'
  assert.ok(check(s,[],'I refused to lead the event, then took it on.').issues.length)
  const t='I sent my draft on 2 March 2025. The editor published it on 8 March 2025.'
  assert.ok(check(t,[],'On 8 March 2025 I published my draft.').issues.length)
  assert.deepEqual(check(t,[],'On 8 March 2025 the editor published my draft.').issues,[])
})

test('permission to describe a missing responsibility is limited to the actual project',()=>{
  const run=(limit,s)=>check('I coached volunteers.',[limit],s)
  const bounded='I had no direct reports on this project.'
  assert.deepEqual(run('No direct reports, hiring or budget authority.',bounded).issues,[])
  for(const limit of ['No evidence of direct reports.', 'No direct reports until July.', 'No direct reports, except during orientation.'])
    assert.ok(run(limit,bounded).issues.length)
  assert.ok(run('No direct reports.','I had no direct reports at any employer.').issues.length)
})

test('an unknown schedule or follow-up refers only to documented groups and tasks',()=>{
  const run=s=>check('I updated the exercise for students in two workshops.',['No follow-up results.'],s)
  assert.deepEqual(run('I cannot verify the schedule for those workshops.').limitations,[1])
  assert.deepEqual(run('I cannot verify whether students did the exercise after the update.').limitations,[1])
  for(const s of ['I cannot verify the schedule for those meetings.',
    'I cannot verify the schedule for those workshops at Fictional Works.',
    'I cannot verify whether volunteers did the exercise after the update.',
    'I cannot verify whether students did the exercise after I managed the team.'])
    assert.deepEqual(run(s).issues,[1])
})

test('uncertainty about multiple responsibilities is bounded to complete noun phrases',()=>{
  const run=text=>check('Edited manuals.',[],text)
  for(const duties of ['writer supervision or publication approval','staff supervision and budget approval','hiring or payroll'])
    assert.deepEqual(run('I cannot verify responsibility for '+duties+'.'),{issues:[],limitations:[1]})
  for(const tail of ['writer supervision or publication approval at Fictional Works.',
    'writer supervision and I approved releases.', 'staff supervision or hiring 20 developers.',
    'payroll and staffing after I led a team.', 'staff supervision and approving releases.',
    'staff supervision, but I approved releases.', 'publication approval or ownership of the company.'])
    assert.deepEqual(run('I cannot verify responsibility for '+tail).issues,[1],tail)
  assert.deepEqual(run('I cannot verify responsibility for hiring or payroll. I approved releases.').issues,[2])
  assert.deepEqual(run('I never had responsibility for writer supervision or publication approval.').issues,[1])
})

test('a proposed cut is distinct from a past result',()=>{
  assert.equal(proposedOnly('I would cut the optional introduction to leave time for questions.'),true)
  for(const past of ['I cut costs by 50%.','I reduced time by four minutes.','The team cut expenses.'])
    assert.equal(proposedOnly('I would cut the opening. '+past),false)
})

test('shared definitions and conditional documentation keep the actor and the kind of hold',()=>{
  const source='Jointly defined the overdue metric with shop supervisors. Documented when a parts hold should pause the clock.'
  const run=draft=>check(source,[],draft).issues
  const valid='Supervisors and I defined the overdue metric. I documented when parts holds pause the clock.'
  assert.equal(valid.length,92)
  assert.deepEqual(run(valid),[])
  for(const wrong of [
    valid.replace('Supervisors and I','I'),
    valid.replace('Supervisors','Engineers'),
    valid.replace('when parts holds pause','that every parts hold pauses'),
    valid.replace('parts holds','holds'),
    valid.replace('documented','decided')
  ])assert.ok(run(wrong).length,wrong)
})

test('unknown adoption stays unknown even with a third-party subject',()=>{
  const source='Interviewed six tool librarians and proposed showing the next reservation before extending a due date.'
  const base='I interviewed'+source.slice(11)+' '
  const run=suffix=>check(source,['Adoption and results are unknown.'],base+suffix)
  assert.deepEqual(run('I cannot verify whether the proposal was adopted.'),{issues:[],limitations:[2]})
  for(const suffix of ['Librarians adopted the proposal.','The proposal was adopted.','Librarians rejected it.',
    'Adoption was 0%.','Adoption was 15%.','I cannot verify whether the proposal was adopted, but it cut delays.'])
    assert.ok(run(suffix).issues.length,suffix)
})

test('report specifications do not grant delivery credit for work assigned to others',()=>{
  const e={id:'brief',text:'Mapped payments and specified reporting requirements.',limits:['Never "I built the models/ETL/dashboards" for this project'],others:'Engineers built ETL. Models and dashboards specified by the analyst, built by others.'}
  const run=(text,source=e)=>checkPassage({profile:{jobs:[]},evidence:[source]},text,[source.id]).issues
  for(const text of ['I built the dashboards.','I developed a dashboard.','I created the data models.',
    'I implemented the ETL.','I designed and built Power BI dashboards.','We built the models.',
    'I specified reporting requirements and built the dashboards.','The dashboards were built by me.']){
    assert.ok(run(text).length,text)
  }
  assert.deepEqual(run('I specified reporting requirements.'),[])
  assert.deepEqual(run('I built the dashboards.',{id:'delivery',text:'Built the dashboards.',limits:[]}),[])
  assert.deepEqual(run('I wrote SQL.',{...e,text:'Wrote SQL and specified dashboards.'}),[])
})

test('a second citation cannot grant implementation credit on the wrong project',()=>{
  const scope={id:'scope',text:'Specified reporting for sales.',others:'Dashboards built by others.',limits:[]}
  const other={id:'product',text:'Built a prototype to analyze sales data.',limits:[]}
  const ctx={profile:{jobs:[]},evidence:[scope,other]}
  const run=line=>checkPassage(ctx,line,['scope','product']).issues
  assert.deepEqual(run('I built the dashboards for sales.'),[1])
  other.text='Built dashboards for staffing.'
  assert.deepEqual(run('I built dashboards for staffing.'),[])
  assert.deepEqual(run('I built dashboards for sales.'),[1])
})

test('future implementation steps stay separate from personal implementation history',()=>{
  const item={id:'plan',text:'Mapped invoices and specified reporting requirements.',
    limits:['Never "I built the models/ETL/dashboards" for this project'],others:'Engineers built ETL. Models and dashboards built by others.'}
  const run=text=>checkPassage({profile:{jobs:[]},evidence:[item]},text,['plan']).issues
  const plan='I would compare the source records before building dashboards.'
  assert.deepEqual(run(plan),[])
  assert.deepEqual(run('I specified reporting requirements. '+plan),[])
  assert.deepEqual(run('I’d check the inputs before creating the model.'),[])
  assert.deepEqual(run('I would reconcile invoice counts before creating a dashboard.'),[])
  assert.deepEqual(run('I would confirm data ownership before implementing ETL.'),[])
  assert.deepEqual(run(plan+' I built the dashboards.'),[2])
  for(const when of ['back then','in those days','at the time','throughout that job','as last time','every Friday']){
    const habit='I would check source records '+when+' before building dashboards.'
    assert.deepEqual(run(habit),[1],habit)
  }
  for(const bad of ['I built the dashboards.','I would check the dashboards I built.',
    'I would draw on my experience building dashboards.','I would repeat last year’s work creating the model.',
    'I would compare the source records before building dashboards, as I did previously.',
    'I would rely on years of building dashboards before creating the model.',
    'I would compare the source records before building dashboards, just like last time.',
    'I would compare the source records before building dashboards, as at my previous job.']){
    assert.ok(run(bad).length,bad)
  }
})
