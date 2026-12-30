import test from 'node:test'
import assert from 'node:assert/strict'
import {editorialPass,openingGuide} from './editorial-pass.mjs'
import {projectOptions} from './project-bullets.mjs'
import {boundedBrief} from './hosted-strategy.mjs'
import {strategyTask,planAuditTask} from './application-plan.mjs'

const item=(id,text,job='EMP-INDEPENDENT')=>({id,text,job,limits:[],topics:[],variant:id+'-v1'})
const dev=item('dev','Reviewed requirements and automated tests for reporting tools.')
const plan=item('planning','Wrote user stories and acceptance criteria for trial features.')
const users=item('feedback','Used tester feedback to improve the review screen.')
const hidden=item('private','Used tester feedback to improve an excluded prototype.')
const profile={jobs:[{id:'EMP-INDEPENDENT',name:'Example',title:'Developer',start:'2022-05',end:null}],items:[dev,plan,users,hidden]}
const selection={fullTimeline:true,selected:[dev],other:[plan,users]}
const role={title:'Service Designer',description:'Document requirements, analyze user needs and improve workflows. Plan testing.'}
const options=job=>projectOptions(profile,job,selection,id=>id)
test('adjacent work must add a duty and remain in the selected evidence pool',()=>{
 const before=structuredClone(profile)
 assert.deepEqual(options(role).map(o=>o.record.item.id).sort(),['dev','feedback','planning'])
 assert.deepEqual(options({title:'Proofreader',description:'Edit books.'}),[])
 assert.deepEqual(options({title:'Test engineer',description:'Manage testing.'}).map(o=>o.record.item.id),['dev'])
 assert.deepEqual(profile,before)
})
test('a concrete automation example survives a full packet without displacing dated positions',()=>{
 const project=options(role)[0]
 const title='Quality coordinator'
 const description='Use test automation and write test scripts for new releases.'
 const prior=Array.from({length:14},(_,i)=>item('record'+i,'Validated test scripts for releases.',i%2?'first':'second'))
 const goal=item('goal','Planned automated test cases.','first')
 const proof=item('proof','Automated shipment tracking test cases.','first')
 const evidence=[...prior,goal,proof,project.record.item].map(e=>({...e,independent:e.job==='EMP-INDEPENDENT'}))
 const request={role:{title,description},questions:[],skills:[],evidence}
 const result=boundedBrief(request,{fullTimeline:true,selected:prior,other:[goal,proof,project.record.item],skills:[]},[project])
 assert.equal(result.evidence.length,12)
 assert.equal(result.employment.length,2)
 assert.ok(result.evidence.some(e=>e.id==='proof'))
 assert.ok(!result.evidence.some(e=>e.id==='goal'))
})
test('editor prioritizes relevant technical proof by position without copying private evidence',()=>{
 const brief={role:{...role,title:'Data analyst'},employment:[['a']],bulletIds:['b'],evidence:[{text:'Reconciled balances using SQL for private supplier.'}]}
 const advice=editorialPass(brief)
 assert.match(advice,/evidence entry 1/)
 assert.match(advice,/distinct responsibilities/)
 assert.match(advice,/feedback changed a specific feature/)
 assert.doesNotMatch(advice,/private supplier/)
 assert.doesNotMatch(editorialPass({...brief,role:{title:'Librarian',description:'Index books.'}}),/evidence entry/)
 assert.doesNotMatch(editorialPass({...brief,evidence:[{...brief.evidence[0],independent:true}]}),/evidence entry/)
 assert.ok(strategyTask.includes(openingGuide))
 assert.ok(!planAuditTask.includes(openingGuide))
})

test('editors distinguish demo access from adoption without including private details',()=>{
 const brief={role,bulletIds:['A'],evidence:[{independent:true,scopes:['demo/early-feedback stage'],text:'private contents'}]}
 assert.match(editorialPass(brief),/say demo explicitly/)
 assert.doesNotMatch(editorialPass(brief),/private contents/)
 assert.doesNotMatch(editorialPass({...brief,evidence:[]}),/say demo explicitly/)
})
