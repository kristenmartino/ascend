import test from 'node:test'
import assert from 'node:assert/strict'
import {discoverCompany} from './discover-company.mjs'
import {researchArea} from './research-fit.mjs'
import {pickResearch} from './automatic-research.mjs'
import {researchPath,employerOrigin} from './employer-site.mjs'
const checkedOn=new Date().toISOString().slice(0,10)
const root='https://sample.invalid/'
const role={company:'Sample',title:'Revenue Operations Analyst',description:'Track relief shifts and placements. Confirm interest and start dates for each placement.'}
const slogan='Your next hire is just a temporary shift away!'
const rule='If a worker is hired, later shifts are removed after the start date.'
const denied=()=>{throw Error('No network access')}
const page=(names,blocks,links=[])=>({names,blocks,links,checkedOn})
test('service titles require both the listing host and corroborating text',async()=>{
 const title='Sample Workforce Management'
 const text='Employers use Sample to find available staff for temporary assignments.'
 const details=root+'providers/contract-to-hire'
 const read=(name,copy)=>async link=>link===root?page([name],[copy],[details]):page([],[slogan,rule])
 const area=researchArea(role)
 const found=await discoverCompany(role.company,root,denied,read(title,text),area)
 assert.equal(found.length,2)
 assert.equal(pickResearch(role,found)?.reference.note,rule)
 assert.equal(pickResearch(role,[page([],[]),{...found[1],blocks:[slogan]}]),null)
 for(const [name,copy] of [[title,'Employers use other tools to find available staff.'],['Sample Other Company',text],['NotSample Workforce Management',text]])
   assert.deepEqual(await discoverCompany(role.company,root,denied,read(name,copy),area),[])
})
test('public billing conditions retain their qualifiers and do not expose account links',()=>{
 const job={company:'Sample',title:'Payments Product Manager',description:'Manage subscription billing and payment processors. Monitor rebills and chargebacks.'}
 const note='Customers may receive a refund for unused service if their plan changes.'
 const url=root+'refunds-policy'
 assert.equal(researchArea(job),'billing')
 assert.equal(pickResearch(job,[{url,checkedOn,blocks:[note]}])?.reference.note,note)
 for(const path of ['account/contract-to-hire','apply/temp-to-hire','refunds-policy?account=1','refunds-policy/update','careers/temp-to-hire','providers/temp-to-hire#apply'])
  assert.equal(researchPath(root+path),false)
})
test('the verified short domain cannot establish identity alone or authorize another redirect',async()=>{
 // The production alias is exercised with fictional page bodies and no network.
 const brand='FuturHealth',start='https://futurhealth.com/',target='https://fh.co/'
 const go=async (move,name)=>{
  const seen=[]
  const found=await discoverCompany(brand,start,denied,async url=>{
   seen.push(url)
   if(url===target)return page([name],['Customers can change their subscription after each billing cycle.'])
   throw Object.assign(Error(),{homepage:move})
  })
  return {seen,found}
 }
 const valid=await go('https://landing.fh.co/',brand)
 assert.deepEqual(valid.seen,[start,target])
 assert.equal(valid.found[0].url,target)
 assert.equal(employerOrigin('Other',target),'')
 assert.deepEqual((await go('https://landing.fh.co/','Other')).found,[])
 for(const location of ['https://landing.fh.co.other.invalid/','http://landing.fh.co/','https://landing.fh.co/?x=1','https://landing.fh.co/account','https://other.invalid/']){
  const {seen,found}=await go(location,brand)
  assert(!seen.includes(target)&&!seen.includes(location))
  assert.deepEqual(found,[])
 }
})
