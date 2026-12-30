import test from 'node:test'
import assert from 'node:assert/strict'
import {alignSkills,recoverDuty} from './draft-coverage.mjs'
const role={title:'Operations analyst',description:'Document requirements and test workflows.'}
const pool=['Mapping','Analysis','Operations','Workflows','Planning','Python','SQL (joins and CTEs)'].map((label,id)=>({label,id,links:['job']}))
const source={text:'Wrote SQL to validate invoices. Developed exports using Python.',limits:[]}
const record={id:'job',text:'Used SQL to check balances. Developed exports using Python.',source}
const selected=[0,1,2,3,4,5]
test('a verified method used for a relevant check wins a slot over an incidental language',()=>{
 const next=alignSkills(selected,pool,[record],role)
 assert.deepEqual(next,[0,1,2,3,4,6])
 assert.deepEqual(alignSkills(next,pool,[record],role),next)
 assert.deepEqual(alignSkills(selected,pool,[record],{...role,title:'Python engineer'}),selected)
 assert.deepEqual(alignSkills([0,1,2],pool,[record],{title:'Librarian',description:'Catalog books.'}),[0,1,2])
})
test('tool matching requires the same affirmative evidence and a professional skill link',()=>{
 for(const change of [{id:'other'},{text:'Used NoSQL to check balances.'},{text:'Never used SQL to check balances.'},
  {source:{...source,independent:true}},{source:{...source,limits:['No SQL work.']}},{source:{text:'Designed reports.'}}])
   assert.deepEqual(alignSkills([0,1,2],pool,[{...record,...change}],role),[0,1,2])
 for(const change of [{label:'SQL and Power BI'},{basis:'portfolio'}])
   assert.deepEqual(alignSkills([0,1,2],pool.map(s=>s.id===6?{...s,...change}:s),[record],role),[0,1,2])
})
const bullet=(id,text)=>({ids:[id],text})
const first={bullets:[bullet('p','Drafted user stories from field interviews.')]}
const plan={summary:[bullet('a','Reports.')],answers:[],letter:[],ids:['a','b','c','d','e','x','y','job'],
 skills:[0,1,2,5],bullets:[bullet('x','Designed software.'),bullet('y','Tested releases.')],experience:[bullet('job','Developed exports using Python.')]}
const brief={role,employment:[['job']],skills:pool.map(s=>s.id===5?s:{...s,links:['a']}),bulletIds:['x','p','y'],
 evidence:[{id:'p',independent:true,text:'Created user stories.'},{id:'a',independent:false}]}
test('recovery protects the lead and the dated example at the selection limit',()=>{
 const out=recoverDuty(brief,first,plan)
 assert.equal(out.ids.length,8)
 assert.equal(out.ids[0],'a')
 assert.deepEqual(out.skills,[0,1,2])
 assert.deepEqual(out.experience,plan.experience)
 assert.deepEqual(out.bullets.map(b=>b.ids[0]),['x','p','y'])
 assert.deepEqual(plan.skills,[0,1,2,5])
 assert.equal(recoverDuty(brief,first,out),out)
 for(const b of [{...brief,role:{...role,title:'Python engineer'}},{...brief,bulletIds:['x','y']},
   {...brief,evidence:[]},{...brief,role:{...role,description:'Prepare quarterly budgets.'}}])
    assert.equal(recoverDuty(b,first,plan),plan)
 for(const p of [{...plan,letter:[bullet('job','Example.')]},{...plan,skills:[0,1,5]},
    {...plan,bullets:[bullet('x','I draft user stories.')]},{...plan,experience:[]}])
    assert.equal(recoverDuty(brief,first,p),p)
})
