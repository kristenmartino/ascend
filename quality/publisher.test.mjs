import test from 'node:test'
import assert from 'node:assert/strict'
import {discoverCompany} from './discover-company.mjs'
import {employerOrigin,listingSite,researchPath} from './employer-site.mjs'
import {pageFit} from './research-fit.mjs'
const org='Example Coast'
test('only exact public employer domains can be derived from the listing contact line',()=>{
 assert.equal(listingSite(org,'Read www.examplecoast.test.'),'https://www.examplecoast.test/')
 assert.equal(listingSite(org,'Help at help@examplecoast.test.'),'https://examplecoast.test/')
 assert.equal(listingSite(org,'Email us at a@examplecoast.test or b@examplecoast.org'),'')
 for(const s of ['a@thirdparty.test','www.examplecoast.test.other','examplecoast.test','r@myexamplecoast.test','a@examplecoast.test.bad.fake'])assert.equal(listingSite(org,s),'')
 assert.equal(employerOrigin(org,'https://info.examplecoast.test/path?q=one'),'https://examplecoast.test/')
 assert.equal(employerOrigin(org,'https://about.examplecoast.test/docs'),'https://about.examplecoast.test/')
 assert.equal(employerOrigin(org,'https://other.examplecoast.test/'),'')
})
test('a regional parent must be linked and match on the landing page after an English locale move',async()=>{
 const root='https://www.coastglobal.test/'
 assert.equal(employerOrigin('Coast North America',root),root)
 assert.equal(employerOrigin('Coast',root),'')
 assert.equal(employerOrigin('Coast North America','https://coastalt.test/'),'')
 const forbidden=async()=>assert.fail()
 for(const allowed of [true,false]){
  const rows=await discoverCompany('Coast North America',root,forbidden,async link=>{
   if(link===root)throw Object.assign(Error(),{homepage:'/en'})
   if(link!==root+'en')throw Error()
   return {names:[allowed?'Coast Business Services':'Other Company'],blocks:['Workflow tools for invoicing and sales operations.']}
  })
  assert.equal(rows.length,allowed?1:0)
 }
 assert.ok(researchPath(root+'en'))
 assert.ok(!researchPath(root+'en/login'))
})
test('an explicitly named public feature can outrank a generic company statement',()=>{
 const url='https://examplecoast.test/products/fulfillment-center/'
 const job={title:'Delivery specialist',description:'Configure the Fulfillment Center for new stores.'}
 const fact='Teams can filter incoming orders by supplier and destination.'
 assert.ok(pageFit(job,url,fact)>pageFit(job,url,'Reporting and analytics in one place.'))
 assert.equal(pageFit({...job,description:'Manage accounting.'},url,fact),0)
})
