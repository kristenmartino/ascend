import test from 'node:test'
import assert from 'node:assert/strict'
import {coverageExamples} from './resume.mjs'
import {writerPacket} from './desktop.mjs'
import {checkPassage} from './factual.mjs'
import {prepare} from './package.mjs'
import {sampleProfile,sampleJobs} from '../sample-data.mjs'

function history(){
 const jobs=Array.from({length:6},(_,i)=>({name:'Company '+i,title:'Analyst',id:'j'+i,start:(2024-i)+'-01',end:(2024-i)+'-12'}))
 const items=jobs.map(({id,name},i)=>({id:'example'+i,job:id,employer:name,text:'Checked report '+i+'.',direct:i===2?0.8:i,limits:[]}))
 return {profile:{jobs,items},evidence:structuredClone(items),plan:{selected:structuredClone(items)}}
}
const ids=['example1','example0']
test('retain lead order and add only selected, distinct earlier roles with direct evidence',()=>{
 const ctx=history(),before=structuredClone(ctx)
 assert.deepEqual(coverageExamples(ctx,ids).map(x=>x.id),['example5','example4'])
 assert.deepEqual(ctx,before)
 assert.deepEqual(coverageExamples(ctx,['example0']),[])
 for(const edit of [
  c=>c.profile.jobs[5].end=null,c=>c.profile.jobs[5].start='2031-01',
  c=>c.evidence[5].employer='Wrong',c=>c.plan.selected.pop(),c=>c.profile.items.pop(),
  c=>c.plan.selected[5].direct=0,c=>c.evidence[4].text=c.evidence[5].text,
  c=>c.plan.selected[5].text+=' Additional result.',c=>c.profile.jobs[5].title=''
 ]){
   const c=history();edit(c)
   assert.ok(!coverageExamples(c,ids).some(e=>e.id==='example5'))
 }
})
test('a second reporting action is joined only with intact source scope and another passage check',()=>{
 const ctx=prepare({profile:sampleProfile,job:sampleJobs[0],questions:[]})
 const e=ctx.evidence[0]
 Object.assign(e,{text:'Built weekly reports for planning. Developed monthly reports and presented findings to managers.',others:null,limits:[],contribution:'personal'})
 const prose=writerPacket(ctx).evidence[0].firstPerson
 assert.equal(prose,'I built weekly reports for planning, and developed monthly reports and presented findings to managers.')
 assert.deepEqual(checkPassage(ctx,prose,[e.id]).issues,[])
 e.others='A colleague presented the findings.'
 assert.doesNotMatch(writerPacket(ctx).evidence[0].firstPerson||'',/, and developed/)
})
test('do not resolve a tie by guessing or moving to an unrelated third choice',()=>{
 const c=history()
 c.plan.selected.push({...c.plan.selected[5],id:'tie'})
 assert.ok(!coverageExamples(c,ids).some(e=>e.job==='j5'))
})
test('coverage never inserts a newer or overlapping role or guesses a missing date',()=>{
 const ctx=history()
 for(const dates of [{start:'2025-01',end:'2025-04'},{start:'2022-01',end:'2023-01'}]){
   const c=structuredClone(ctx)
   Object.assign(c.profile.jobs[5],dates)
   assert.deepEqual(coverageExamples(c,ids).map(e=>e.id),['example4','example3'])
 }
 ctx.profile.jobs[5].end=ctx.profile.jobs[4].start
 assert.deepEqual(coverageExamples(ctx,ids).map(e=>e.id),['example5','example3'])
 ctx.profile.jobs[0].start=''
 assert.deepEqual(coverageExamples(ctx,ids),[])
})
