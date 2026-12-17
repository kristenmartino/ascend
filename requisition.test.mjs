import test from 'node:test'
import assert from 'node:assert/strict'
import {saveJob,workspace,blankJob} from './workflow.mjs'
import {packet,destination} from './delivery.mjs'
import puppeteer from 'puppeteer-core'
import {submitApplication} from './employer-browser.mjs'

test('direct preflight compares approved requisition with posted requisition before opening a form',async t=>{
  const role={...blankJob(),company:'Example',title:'Analyst',reqId:'REQ-A',url:'https://job-boards.greenhouse.io/demo/jobs/123',
    resume:'ALEX TAYLOR\nOrlando, FL · 202.555.0100 · alex@example.org\n\nEXPERIENCE\n'+'• Reporting projects\n'.repeat(14)}
  const job=saveJob(workspace(),role,'Reviewer','approve').jobs[0]
  const docs=packet(job,'alex@example.org')
  assert.equal(docs.reqId,'REQ-A')
  const body=JSON.stringify({id:123,requisition_id:'REQ-B',company_name:'Example',title:'Analyst',content:'Analyze mock data. '.repeat(40)})
  const request=t.mock.method(globalThis,'fetch',async()=>new Response(body,{headers:{'content-type':'application/json'}}))
  const launch=t.mock.method(puppeteer,'launch',async()=>{throw Error('Unexpected browser launch')})
  const guard=t.mock.fn()
  const result=await submitApplication({target:destination(job),docs},guard)
  assert.deepEqual(result,{reason:'changed'})
  assert.equal(request.mock.callCount(),1)
  assert.equal(guard.mock.callCount(),0)
  assert.equal(launch.mock.callCount(),0)
  assert.doesNotMatch(JSON.stringify(request.mock.calls[0].arguments),/REQ-A|alex|202.555/i)
})
