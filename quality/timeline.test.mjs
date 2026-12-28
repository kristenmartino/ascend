import test from 'node:test'
import assert from 'node:assert/strict'
import {PDFDocument} from 'pdf-lib'
import {makePdf} from '../application-pdf.mjs'
import {compose,evidenceGroup,planDraft,subset} from '../tailor.mjs'
import {sampleProfile,sampleJobs} from '../sample-data.mjs'
import {chronology,scopedBullet,supportingWork} from './timeline.mjs'
import {datedTitle} from './resume.mjs'
import {coordinatedDraft} from './application-plan.mjs'

const job=sampleJobs[0]
function history(){
 const profile=structuredClone(sampleProfile)
 for(let i=0;i<4;i++){
   const id='prior'+i
   profile.jobs.push({id,name:i?'Company '+i:profile.jobs[1].name,title:'Analyst '+i,start:(2019-i)+'-01',end:(2019-i)+'-12'})
   profile.items.push({...profile.items[0],job:id,id,variant:'record'+i,text:'Checked sales reports for region '+i+' and identified weekly discrepancies between invoices and the warehouse records for store managers.'})
 }
 return profile
}
test('default documents preserve all positions with exact dates, even when no bullet is available',async()=>{
 const p=history()
 p.items.pop()
 for(const row of p.items.filter(i=>i.job.startsWith('prior')))p.items.push({...row,id:row.id+'a',variant:row.variant+'a',
   text:'Investigated missing orders for '+row.job+' and worked with managers to confirm whether returns in the sales ledger had been applied to the right week before close.'})
 p.jobs.reverse()
 const plan=planDraft(p,job),draft=compose(p,job,plan)
 const text=draft.resume
 const roles=chronology(p.jobs)
 assert.equal(roles.length,6)
 let prev=-1
 for(const role of roles){
   const label=role.name+'\n'+datedTitle(role)
   assert.equal(text.split(label).length,2)
   assert.ok(text.indexOf(label)>prev)
   prev=text.indexOf(label)
 }
 assert.ok(text.includes('PROFESSIONAL EXPERIENCE'))
 assert.ok(!text.includes('region 3'))
 assert.ok(!compose(p,job,subset(plan,['report','accuracy'])).resume.includes('Company 1'))
 const packet={...draft,first:'Alex',last:'Taylor',company:'Sample'}
 const pdf=await makePdf(packet)
 assert.equal((await PDFDocument.load(pdf)).getPageCount(),2)
 assert.deepEqual(pdf,await makePdf(packet))
 assert.equal((await PDFDocument.load(await makePdf({...packet,coverLetter:'Dear team,\n\nThank you.'},'coverLetter'))).getPageCount(),1)
})
test('no new claims from partial dates, stale variants, ambiguous sources or a removed selection',()=>{
 const p=history(),item=p.items.at(-1)
 for(const edit of [{end:undefined},{start:'2022-13'},{end:'2001-01'},{title:'Title\n• invented'}])
   assert.equal(chronology([{...p.jobs.at(-1),...edit}]),null)
 const run=(row,fullTimeline=true)=>supportingWork(p,{fullTimeline,selected:[row]},[p.items[0]],evidenceGroup)
 assert.deepEqual(run(item),[item])
 for(const edit of [{variant:'wrong'},{job:'retail'},{text:'Built the store system.'}])
   assert.deepEqual(run({...item,...edit}),[])
 assert.deepEqual(run(item,false),[])
 p.items.push({...item,id:'duplicate'})
 assert.deepEqual(run(item),[])
})
test('preserve independent and internal scope and block duplicate group variants',()=>{
 const p=history()
 const item={...p.items.at(-1),id:'TW-REPORT-SECOND'}
 p.items[p.items.length-1]=item
 assert.deepEqual(supportingWork(p,{fullTimeline:true,selected:[item]},[{...p.items[0],id:'TW-REPORT-FIRST'}],evidenceGroup),[])
 assert.match(scopedBullet({job:'EMP-INDEPENDENT',text:'Used synthetic data.',contribution:'personal, AI-assisted'}),/^AI-assisted project — Used synthetic data/)
 assert.match(scopedBullet({text:'Developed and tested customer-facing data features in Python; wrote tests.',limits:['Software was internal-customer-facing.'],contribution:'personal'}),/^Internal customers — /)
})
test('writer citations remain bounded while additional employment stays local and traceable',async()=>{
 const p=history()
 for(const id of ['returns','planning'])p.items.push({...p.items[0],id,variant:id+'-v1',text:'Reviewed weekly '+id+'.'})
 const plan=planDraft(p,job)
 const row=(text,...ids)=>({text,ids})
 const result={strategy:{need:'Reports.',caseForInterview:'Reconciling returns.',gap:'External use unknown.',researchEffect:'Posting only.'},
   ids:['accuracy','report','launch','mapping','returns','planning'],skills:['sql','bi','delivery'],
   summary:[row('Investigated sales discrepancies using SQL.','accuracy'),row('Built Power BI reports for managers.','report')],
   letter:[row('I would start with a returned order at Sample Markets.'),row('I checked for duplicate returns.','accuracy'),row('I would ask which reporting week to use.')],answers:[]}
 const run=ok=>coordinatedDraft(p,job,plan,null,{write:()=>result,audit:unit=>{
   assert.ok(unit.records.every(r=>result.ids.includes(r.id)))
   return {part:unit.part,supported:ok,relevant:true,reason:'Checked.',quotes:Object.fromEntries(unit.records.map(r=>[r.id,r.text]))}
 }})
 const d=await run(true)
 assert.equal(d.trace.sources.length,10)
 for(const role of p.jobs)assert.ok(d.resume.includes(role.name+'\n'+datedTitle(role)))
 assert.deepEqual(d.trace.summary,['accuracy','report'])
 assert.deepEqual(d.trace.skills,result.skills)
 await assert.rejects(run(false),/Withheld/)
})

test('incomplete and reversed dates never produce a current or impossible range',()=>{
 for(const end of [undefined,'','2010-01','2020-14']){
   const p=history(),j=p.jobs.at(-1)
   j.end=end
   const draft=compose(p,job,planDraft(p,job))
   assert.equal(datedTitle(j),'Analyst 3  |  Started 01/2016')
   assert.ok(draft.resume.includes(datedTitle(j)))
   assert.ok(draft.trace.checks.some(s=>s.includes('role dates')))
 }
})
