// Run against the fictional post-build configuration in Backlog.md.
// Two independent logins share a revision-checked pipeline. No request leaves Chrome.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {launchBrowser} from './employer-browser.mjs'
import {workspace,scoreJob} from './workflow.mjs'
import {sampleJobs,sampleProfile} from './sample-data.mjs'

test('one member ranks a mixed batch and the other prepares it without submitting',{skip:process.env.ASCEND_REVIEW_TEST!=='1'},async()=>{
  const origin='https://ascend-test.invalid'
  const links=[10101,20202,30303].map(id=>'https://job-boards.greenhouse.io/example/jobs/'+id)
  const errors=[],reads=[],writes=[],research=[]
  const profiles=new Map()
  let snapshot={data:workspace({jobs:[],automatedSubmissionsPaused:true}),revision:9}
  const browser=await launchBrowser()
  try{
    const p=await browser.newPage()
    p.setDefaultTimeout(10000)
    p.on('pageerror',e=>errors.push(e.message))
    await p.setRequestInterception(true)
    p.on('request',async req=>{
      const u=new URL(req.url()),path=u.pathname
      if(u.protocol==='data:')return req.continue()
      if(u.origin!==origin){errors.push('Unexpected network origin');return req.abort()}
      if(path==='/'||path.startsWith('/_next/static/')){
        const file=path==='/'?'.next/server/pages/index.html':'.next'+path.slice(6)
        const contentType=path==='/'?'text/html; charset=utf-8':path.endsWith('.css')?'text/css':'application/javascript'
        return req.respond({status:200,contentType,body:await readFile(file)})
      }
      const json=(body,status=200)=>req.respond({status,contentType:'application/json',body:JSON.stringify(body)})
      if(path==='/auth/v1/token'){
        const {email}=JSON.parse(req.postData()),id=email.split('@')[0]
        return json({access_token:id,expires_at:2100000000,user:{id,email}})
      }
      const auth=req.headers().authorization
      if(path==='/rest/v1/rpc/shared_review_role')return json('member')
      if(path==='/rest/v1/members')return json([{id:auth.slice(7)}])
      if(path==='/rest/v1/career_records'&&u.searchParams.get('record_key')==='like.h:*')
        return req.respond({status:200,headers:{'Content-Range':'*/0'},contentType:'application/json',body:'[]'})
      if(path==='/rest/v1/career_profiles'){
        const owner=auth.slice(7),row=profiles.get(owner)
        if(req.method()!=='POST'&&u.searchParams.get('owner_id')!=='eq.'+owner)return json([],403)
        if(req.method()==='GET')return json(row?[row]:[])
        if(req.method()==='POST'&&row)return json([],409)
        if(req.method()==='PATCH'&&u.searchParams.get('revision')!=='eq.'+row?.revision)return json([])
        const saved={owner_id:owner,revision:1,...JSON.parse(req.postData())}
        profiles.set(owner,saved)
        return json([saved])
      }
      if(path==='/rest/v1/pipeline'){
        if(req.method()==='PATCH'){
          writes.push(auth)
          if(u.searchParams.get('revision')!=='eq.'+snapshot.revision)return json([])
          snapshot=JSON.parse(req.postData())
        }
        return json([snapshot])
      }
      if(path==='/rest/v1/career_records'&&req.method()==='GET'){
        return json([{owner_id:auth.slice(7),record_key:'t:sample',revision:1,
          payload:JSON.stringify({company:'Private Example',hook:'private-note-marker'})}])
      }
      if(path==='/api/posting'){
        const body=JSON.parse(req.postData()),index=links.indexOf(body.url)
        if(body.kind==='employer'){
          research.push(body)
          return json(body.company==='Sample Markets'?[{url:'https://samplemarkets.invalid/',checkedOn:new Date().toISOString().slice(0,10),
            blocks:['Our merchandising committee compares weekly sales and returns before changing the product mix.']}]:[])
        }
        reads.push({auth,method:req.method(),body})
        if(!sampleJobs[index])return json({},422)
        const role=sampleJobs[index]
        return json({...role,url:body.url,description:(role.description+' ').repeat(6),
          location:'Remote, US',validThrough:null,checkedAt:new Date().toISOString()})
      }
      if(path==='/api/draft'&&JSON.parse(req.postData()).action==='status')
        return json({spending:{spent:'0',seen:0,unverified:'0'},automatic:false})
      if(path==='/api/study')return json({})
      if(req.method()!=='GET'||path.startsWith('/api/'))errors.push('Unexpected request '+path)
      return json([])
    })
    const click=async prefix=>{
      const el=await p.waitForFunction(text=>[...document.querySelectorAll('button,summary')].find(e=>
        e.getClientRects().length&&!e.disabled&&e.textContent.trim().startsWith(text)),{},prefix)
      await el.evaluate(e=>e.click())
    }
    async function signIn(member){
      await p.goto('about:blank')
      await p.goto(origin,{waitUntil:'networkidle0'})
      await p.type('input[name=email]',member+'@example.org')
      await p.type('input[name=password]','fixture')
      await click('Sign in')
      await p.waitForFunction(()=>document.body.innerText.includes('Automated submissions paused'))
    }
    async function fitsScreen(){
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
      assert.equal(await p.evaluate(()=>Array.from(document.querySelectorAll('dialog[open],dialog[open] div'))
        .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).length),0)
    }
    await p.setViewport({width:390,height:844})
    await signIn('helper')
    await click('Add job links')
    const area='dialog textarea[aria-label="Job links"]'
    await p.waitForSelector(area,{visible:true})
    await p.focus(area)
    await p.keyboard.sendCharacter([links[1],links[0]+'?gh_src=secret-marker#abc',links[2],links[0]].join('\n'))
    await fitsScreen()
    await click('Score and add')
    await p.waitForFunction(()=>document.querySelector('dialog[open]')?.innerText.includes('View queue'))
    await fitsScreen()
    const summary=await p.$eval('dialog[open]',el=>el.innerText)
    assert.match(summary,/verify this posting/i)
    assert.match(summary,/Repeated link/i)
    assert.deepEqual(writes,['Bearer helper'])
    assert.equal(snapshot.revision,10)
    assert.deepEqual(reads.sort((a,b)=>a.body.url.localeCompare(b.body.url)),
      links.map(url=>({auth:'Bearer helper',method:'POST',body:{url}})))
    const {data}=snapshot
    assert.equal(data.automatedSubmissionsPaused,true)
    assert.equal(data.dailyBatch,undefined)
    assert.deepEqual(data.jobs.map(j=>j.url).sort(),links.slice(0,2))
    assert.doesNotMatch(JSON.stringify(data),/private-note-marker|secret-marker/)
    for(const job of data.jobs){
      assert.equal(job.status,'Saved')
      assert.equal(job.updatedBy,'helper@example.org')
      assert.equal(job.descriptionKind,'full')
      assert.equal(scoreJob(job,data.weights).kind,'Fit')
      assert.deepEqual(job.versions,[])
      assert(!job.dispatch&&!job.appliedOn)
    }
    const titles=[...data.jobs].sort((a,b)=>scoreJob(b,data.weights).score-scoreJob(a,data.weights).score).map(j=>j.title)
    assert(titles.every(title=>summary.includes(title)))
    assert(summary.indexOf(titles[0])<summary.indexOf(titles[1]))
    await click('View queue')
    const picker='section[aria-label="Daily applications"] details'
    await p.waitForFunction(sel=>document.querySelectorAll(sel+'[open] input[type=checkbox]:checked').length===2,{},picker)
    await fitsScreen()

    await p.setViewport({width:1280,height:900})
    await signIn('candidate')
    await click('Daily applications')
    await click('Batch tools')
    await p.waitForSelector(picker+' input[type=checkbox]')
    if(!await p.$eval(picker,e=>e.open))await click('Choose roles')
    // The default count can be zero at weekends. Select exactly the imported pair.
    const available=await p.$$eval(picker+' label',labels=>labels.map(label=>{
      const box=label.querySelector('input[type=checkbox]')
      if(box&&!box.checked)box.click()
      return label.textContent
    }))
    assert.equal(available.length,2)
    for(const job of sampleJobs)assert(available.some(text=>text.includes(job.title)))
    await click('Add career profile')
    const upload=profile=>p.$eval('dialog[open] input[accept=".json"]',(el,profile)=>{
      const transfer=new DataTransfer()
      transfer.items.add(new File([JSON.stringify(profile)],'Profile.json',{type:'application/json'}))
      el.files=transfer.files
      el.dispatchEvent(new Event('change',{bubbles:true}))
    },profile)
    await upload({...sampleProfile,privateMarker:'local-profile-only'})
    await click('Save profile')
    await p.waitForFunction(()=>document.body.innerText.includes('Saved profile'))
    assert.equal(profiles.size,1)
    assert.equal(profiles.get('candidate').revision,1)
    await signIn('helper')
    await p.click('button[aria-label="Career profile"]')
    await p.waitForSelector('dialog input[accept=".json"]')
    assert.doesNotMatch(await p.$eval('dialog',e=>e.innerText),/Alex Taylor/)
    await signIn('candidate')
    await click('Daily applications')
    await click('Batch tools')
    await p.waitForFunction(()=>document.body.innerText.includes('Saved profile'))
    assert.equal(await p.$('section[aria-label="Daily applications"] input[type=file]'),null)
    await p.$$eval('section[aria-label="Daily applications"] details input[type=checkbox]',boxes=>{
      for(const box of boxes)if(!box.checked)box.click()
    })
    await click('Prepare 2 applications')
    await p.waitForFunction(()=>document.body.innerText.includes('2 new drafts saved'))
    assert.deepEqual(writes,['Bearer helper','Bearer candidate'])
    assert.equal(snapshot.revision,11)
    assert.equal(snapshot.data.automatedSubmissionsPaused,true)
    assert.equal(snapshot.data.dailyBatch.created,2)
    assert.doesNotMatch(JSON.stringify(snapshot.data),/private-note-marker|local-profile-only|secret-marker/)
    assert(snapshot.data.jobs.every(j=>j.status==='Preparing'&&j.resume&&!j.coverLetter&&
      j.versions.length===1&&!j.versions[0].approvedBy&&!j.dispatch&&!j.appliedOn))
    assert.equal(reads.length,5)
    assert.deepEqual(reads.slice(3).map(r=>r.body.url).sort(),links.slice(0,2))
    assert.deepEqual(research.sort((a,b)=>a.company.localeCompare(b.company)),sampleJobs.map(j=>({kind:'employer',url:'',company:j.company})))
    const market=snapshot.data.jobs.find(j=>j.company==='Sample Markets')
    assert.deepEqual(market.tailoring.sections,['Résumé'])
    assert.match(market.tailoring.checks.join(' '),/samplemarkets.invalid/)
    assert.match(snapshot.data.jobs.find(j=>j.company==='Sample Transit').tailoring.checks.join(' '),/Posting only/)
    assert.equal(market.coverLetter,'')
    assert.doesNotMatch(JSON.stringify(snapshot.data),/merchandising committee|compares weekly sales and returns/i)

    // A page we cannot fetch can still join the pool without replacing the
    // candidate's existing work. Manual input never triggers a form check.
    const prepared=structuredClone(snapshot.data.jobs)
    const before=structuredClone(snapshot.data.dailyBatch)
    await click('Add job links')
    await p.waitForSelector(area,{visible:true})
    await p.focus(area)
    await p.keyboard.sendCharacter('https://careers.example.org/job/200?ref=secret-marker')
    await click('Score and add')
    await click('Paste posting details')
    await p.type('dialog input[name=company]','Third Company')
    await p.type('dialog input[name=title]','Reporting Analyst')
    await p.focus('dialog textarea[name=description]')
    await p.keyboard.sendCharacter('Build reports using SQL, Power BI and Excel. '.repeat(8))
    await click('Score and add this job')
    await p.waitForFunction(()=>document.querySelector('dialog[open]')?.innerText.includes('1 added to the queue'))
    assert.equal(snapshot.data.jobs[0].postingInfo.kind,'pasted')
    assert.equal(snapshot.data.jobs[0].status,'Saved')
    assert.equal(reads.length,5)
    assert.deepEqual(snapshot.data.dailyBatch,before)
    await click('Done')

    await click('View settings')
    await click('Job link scoring criteria')
    await click('Use saved profile')
    await click('Save settings')
    await p.waitForFunction(()=>!document.querySelector('dialog[open]'))
    assert(snapshot.data.linkCriteria.titles.includes('Reporting Analyst'))
    assert.equal(snapshot.data.jobs[0].ratings.interest,100)
    assert.deepEqual(snapshot.data.jobs.slice(1),prepared)
    assert.equal(snapshot.data.automatedSubmissionsPaused,true)
    assert.doesNotMatch(JSON.stringify(snapshot.data.linkCriteria),/privateMarker|alex@example|Built Power BI reports|Example Retail/)
    assert.doesNotMatch(JSON.stringify(snapshot.data),/private-note-marker|local-profile-only|secret-marker/)

    // A concurrent update cannot be overwritten or reported as a success.
    await click('Add job links')
    await p.waitForSelector(area,{visible:true})
    await p.focus(area)
    await p.keyboard.sendCharacter('https://careers.example.org/job/333')
    await click('Score and add')
    await click('Paste posting details')
    await p.type('dialog input[name=company]','Fourth Company')
    await p.type('dialog input[name=title]','Product Analyst')
    await p.focus('dialog textarea[name=description]')
    await p.keyboard.sendCharacter('Manage roadmap planning and feedback with SQL. '.repeat(7))
    snapshot.revision++
    await click('Score and add this job')
    await p.waitForFunction(()=>document.querySelector('dialog[open]')?.innerText.includes('workspace changed'))
    assert.equal(snapshot.data.jobs.length,3)
    assert.equal(await p.$eval('dialog input[name=company]',el=>el.value),'Fourth Company')
    assert.equal(await p.$eval('dialog',el=>el.innerText.includes('View queue')),false)
    assert.equal(writes.length,5)
    await signIn('candidate')
    await p.click('button[aria-label="Career profile"]')
    await p.waitForSelector('dialog input[accept=".json"]')
    await upload({bad:true})
    await p.waitForFunction(()=>document.querySelector('dialog')?.innerText.includes('Choose a valid'))
    assert.equal(profiles.get('candidate').revision,1)
    await upload({...sampleProfile,version:'second'})
    await click('Replace saved profile')
    await p.waitForFunction(()=>!document.querySelector('dialog[open]'))
    assert.equal(profiles.get('candidate').revision,2)
    await p.click('button[aria-label="Refresh workspace"]')
    await p.waitForFunction(()=>!document.querySelector('button[aria-label="Refresh workspace"]').disabled)
    await p.click('button[aria-label="Career profile"]')
    await p.waitForFunction(()=>document.querySelector('dialog')?.innerText.includes('Version second'))
    await click('Remove saved profile')
    await click('Confirm removal')
    await p.waitForFunction(()=>!document.querySelector('dialog[open]'))
    assert.equal(profiles.get('candidate').payload,null)
    assert.equal(profiles.get('candidate').revision,3)
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})
