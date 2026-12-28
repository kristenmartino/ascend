import test from 'node:test'
import assert from 'node:assert/strict'
import {summaryCandidate} from './summary-fit.mjs'

function probe({title='Systems Analyst',description='Test purchases in ArcBuy.',label='ArcBuy / purchasing',text='Tested supplier changes in ArcBuy.',limits=[],independent=false,links=['test'],ids=['lead','test'],skills=['platform'],opening='Mapped supplier codes.',cites=['lead']}={}){
 const brief={role:{title,description},evidence:[
   {id:'lead',independent:false,text:'Mapped supplier codes.'},
   {id:'test',text,independent,limits}],skills:[{id:'platform',label,links}]}
 const draft={ids,skills,summary:[{text:opening,ids:cites}]}
 const saved=JSON.stringify([brief,draft])
 const output=summaryCandidate(brief,draft)
 assert.equal(JSON.stringify([brief,draft]),saved)
 return output
}

test('one selected employment example can fill an omitted platform or title specialty',()=>{
 assert.equal(probe(),2)
 assert.equal(probe({label:'Excel',description:'Test calculations with Excel.',text:'Created Excel models.'}),2)
 assert.equal(probe({label:'Power BI',description:'Build Power BI dashboards.',text:'Checked Power BI visuals.'}),2)
 assert.equal(probe({title:'Product Manager, Payments',description:'Manage subscription renewals.',label:'Payments and billing',text:'Coordinated a payment provider change.'}),2)
 assert.equal(probe({label:'Payroll controls',title:'Payroll Analyst',text:'Helped verify payroll deductions.'}),2)
})

test('a role keyword, skill label, unlinked record or portfolio item alone cannot drive a reminder',()=>{
 for(const options of [{description:'Test purchases.'},{description:'Test purchases in ArcBuyPlus.'},
   {ids:['lead']},{links:['lead']},{skills:[]},{independent:true},{text:'Tested invoice imports.'},
   {text:'Did not implement ArcBuy.'},{text:'Observed a demonstration of ArcBuy.'},
   {limits:['No ArcBuy experience.']},{opening:'Tested ArcBuy changes.'},{cites:['test']},
   {description:'Manage annual reviews.',label:'Manage workflows',text:'Manage annual reviews.'},
   {label:'Power BI',text:'Tested the power supply.',description:'Maintain power monitoring.'},
   {label:'Power BI',text:'Managed a Power BI deployment.',description:'Review Power usage.'},
   {label:'Power BI',text:'Managed Power procurement.',description:'Own Power BI reports.'},
   {label:'Excel',text:'Created Excel reports.',description:'Excel at teamwork.'}])
   assert.equal(probe(options),undefined,JSON.stringify(options))
})
