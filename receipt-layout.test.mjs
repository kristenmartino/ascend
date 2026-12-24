// Match the reported structural characteristics, never visit an employer.
// Both loadPosting and Chromium transport are replaced before inspection.
import test from 'node:test'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'
import {markup,docs,answers} from './receipt-fixture.mjs'
import {inspectDirect,submitApplication} from './employer-browser.mjs'
import {screenStatus} from './screening.mjs'
import {publicPosting} from './posting.mjs'

test('GET and four unnamed widgets keep all six answers reviewable, refuse delivery', {skip:!process.env.ASCEND_TEST_CHROME},async()=>{
  const url='https://job-boards.greenhouse.io/fictiononly/jobs/999999105'
  const target={provider:'greenhouse',url}
  const posting=publicPosting(url)
  const fallback=markup('widgets').replace('method="post" enctype="multipart/form-data"','method="get" enctype="application/x-www-form-urlencoded"')
    .replace('</form>','<input role="combobox" id="optional"></form>')
  const original=global.fetch,launch=puppeteer.launch
  let html,attempts=0,guards=0,reads=0
  const b=await launch.call(puppeteer,{executablePath:process.env.ASCEND_TEST_CHROME,pipe:true,headless:true,
    args:['--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
      '--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=<-loopback>','--disable-quic','--disable-component-update','--disable-sync']})
  try{
    global.fetch=async input=>{
      assert.equal(input,posting.target)
      reads++
      return Response.json({id:posting.id,company_name:docs.company,title:docs.title,requisition_id:docs.reqId,
        content:'Compare sample inventory records and produce fictional dashboards. '.repeat(10)})
    }
    puppeteer.launch=async()=>{
      const page=await b.newPage()
      page.on('request',r=>{
        if(r.method()!=='GET')attempts++
        r.continue=async()=>r.url()===url&&r.method()==='GET'?r.respond({contentType:'text/html',body:html}):r.abort()
      })
      return {newPage:async()=>page,close:()=>page.close()}
    }
    for(const eligible of [true,false]){
      html=eligible?markup('dynamic'):fallback
      const report=await inspectDirect(target,{company:docs.company,title:docs.title,reqId:docs.reqId,hasLetter:false})
      assert.equal(report.screen,true,JSON.stringify(report))
      assert.equal(report.blocked,'')
      assert.equal(report.literalMultipart,eligible)
      assert.deepEqual(report.questions.map(q=>q.kind),['dial','city','textarea','textarea','text','combo'])
      const screen=screenStatus({...report,answers,confirmed:true}).proof
      assert.deepEqual(screen.answers,answers)
      console.log('Six fictional answers reviewable, literalMultipart',report.literalMultipart)
      if(!eligible){
        const guard=Object.assign(async()=>{guards++},{final:async()=>{guards++},budget:{canSend:()=>true}})
        const outcome=await submitApplication({target:{...target,screen},docs:{...docs,url}},guard)
        assert.equal(outcome.reason,'unverified')
      }
    }
    assert.equal(attempts,0)
    assert.equal(guards,0)
    assert.equal(reads,3)
    console.log('No guard, click or POST on the unsupported structure')
  }finally{
    global.fetch=original
    puppeteer.launch=launch
    await b.close()
  }
})
