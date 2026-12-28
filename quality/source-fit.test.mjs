import test from 'node:test'
import assert from 'node:assert/strict'
import {discoverCompany} from './discover-company.mjs'
import {areaPath,researchArea,validArea} from './research-fit.mjs'
import {pickResearch,researchFor} from './automatic-research.mjs'
import {evidenceFit,skillHeading,letterConcern} from './letter-focus.mjs'

const company='Example Coast',root='https://examplecoast.invalid/'
const checkedOn=new Date().toISOString().slice(0,10)
const fact='If a card exceeds its limit, the merchant sees a declined transaction.'
const page={names:[company],blocks:[fact],checkedOn,url:root}
const forbidden=async()=>assert.fail('Unexpected request')
test('directory fallback needs a unique exact company and exact root domain, never article prose',async()=>{
 for(const [title,links,ok] of [[company,[root],true],[company,[root,root.replace('invalid','net')],false],
   [company,[root+'articles/news'],false],['Other',[root],false]]){
  const steps=[{search:[{label:company,description:'Commercial company',id:'Q81'}]},{claims:{}},
    {entities:{Q81:{sitelinks:{enwiki:{title}}}}},{query:{pages:{1:{ns:0,title,extlinks:links.map(x=>({'*':x})),text:'Article prose'}}}}]
  const visits=[]
  const result=await discoverCompany(company,'',async (url,opts)=>{
    const host=new URL(url).hostname
    assert.equal(host,steps.length===1?'en.wikipedia.org':'www.wikidata.org')
    assert.equal(opts.credentials,'omit')
    return Response.json(steps.shift())
  },async link=>{visits.push(link);return page})
  assert.deepEqual(visits,ok?[root]:[])
  assert.doesNotMatch(JSON.stringify(result),/Article prose/)
 }
})
test('published root tolerates a product title or domain title with separate identity evidence',async()=>{
 const read=(title,text)=>async()=>({...page,names:[title],blocks:[text]})
 const get=(title,text)=>discoverCompany(company,root,forbidden,read(title,text))
 assert.equal((await get('Catalog','Example Coast provides invoicing software to wholesale distributors.')).length,1)
 assert.equal((await get('ExampleCoast.invalid Wholesale Services',fact)).length,1)
 assert.deepEqual(await get('ExampleCoast.invalid.other.invalid','Several customers use Example Coast for distribution.'),[])
})
test('a bounded public category promotes matching product pages and never includes job or profile text',async()=>{
 const job={company,title:'Field analyst',description:'Configure inspections for approved permits. Review inspection results and route violations. '.repeat(8),notes:'PrivateNote'}
 assert.equal(researchArea(job),'inspections')
 assert.ok(!validArea('inspections/private')&&!validArea({})&&areaPath('inspections','/products/inspections'))
 const path=root+'products/inspections'
 const seen=[]
 const blocks=['An inspection report can automatically schedule another inspection after a violation.']
 const result=await researchFor(job,async(url,signal,kind,org,area)=>{
   assert.equal(area,'inspections')
   assert.equal(kind,'employer')
   assert.equal(org,company)
   return discoverCompany(company,root,forbidden,async url=>{
     seen.push(url)
     if(url===root)return {...page,links:[...Array.from('abcdefgh',x=>root+'products/catalog'+x),path]}
     return {...page,blocks:url===path?blocks:[]}
   },area)
 },undefined)
 assert.equal(seen.length,7)
 assert.equal(seen[1],path)
 assert.equal(result.reference?.url,path)
 assert.doesNotMatch(JSON.stringify(seen),/PrivateNote|Configure/)
})
test('product consequences outrank navigation and generic testimonials',()=>{
 const job={company,title:'Product manager',description:'Review virtual cards, transactions and merchant payment metrics.'}
 const result=pickResearch(job,[{...page,blocks:['Customer Success Implementation Advisory Partner Resources Review Payments Transactions Status Metrics.',fact]}])
 assert.equal(result.reference.note,fact)
 assert.ok(letterConcern('I would collect metrics for our product.',company,job.description,fact))
 assert.equal(letterConcern('I would review merchant declines against the card limit.',company,job.description,fact),'')
})
test('research may prioritize adjacent work without adding a skill from the target job',()=>{
 const a=evidenceFit('Analyze study data integrity','Linked clinical claims','Built models of claims costs.')
 assert.ok(a>evidenceFit('Analyze study data integrity','','Built models of claims costs.'))
 assert.equal(skillHeading([{links:['one'],label:'Revenue reporting'},{links:['two'],label:'Clinical statistics'}],{id:'one'},'Clinical statistics and revenue reporting'),'Revenue reporting')
})
test('a proposal cannot make up an incident or a policy failure even with a valid duty',()=>{
 const check=s=>letterConcern(s,company,'Configure invoicing and fee schedules.')
 assert.ok(check('A homeowner receives an unexpected invoice for a service that was supposed to be free.'))
 assert.ok(check('I would worry about an invoice being shared without their consent.'))
 assert.equal(check('If a fee changed, I would verify the effective date against the invoice.'),'')
})

test('role-specific operating details beat shopping advice and generic price lists',()=>{
 const choose=(job,...blocks)=>pickResearch({company,...job},[{...page,blocks}])?.reference.note
 const implementation={title:'Implementation manager',description:'Manage payer enrollment and credentialing projects. Track changes and reporting.'}
 const advice='The most important factors are whether it monitors provider data for errors during payer enrollment.'
 const process='Our software flags changes in provider data before they cause coverage gaps.'
 assert.equal(choose(implementation,advice),undefined)
 assert.equal(choose(implementation,advice,process),process)
 const pay={title:'Sales Commissions Analyst',description:'Check contracts, billing and quota credit for sales operations.'}
 const card='Pricing starts at $20 per person billed monthly.'
 const term='The annual contract defines the minimum number of licenses.'
 const credit='Sales credit is assigned only after the signed order is approved.'
 assert.equal(choose(pay,card),undefined)
 assert.equal(choose(pay,card,term),term)
 assert.equal(choose(pay,card,term,credit),credit)
 const buyer={title:'Procurement lead',description:'Review purchasing and invoice matching.'}
 const match='Each invoice is checked against purchase orders for exceptions.'
 assert.equal(choose(buyer,match),match)
 for(const [job,area,path] of [[implementation,'payers','/solutions/provider-enrollment'],[pay,'commissions','/partners/deal-registration'],[buyer,'procurement','/products/purchasing']]){
   assert.equal(researchArea(job),area)
   assert.ok(validArea(area)&&areaPath(area,path))
   assert.ok(!validArea(area+'/other'))
 }
})
