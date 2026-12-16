import test from 'node:test'
import assert from 'node:assert/strict'
import {publicPosting,descriptionKind,fitsJob,capturePosting,pastePosting,summaryWarning} from './posting.mjs'
import {canReadPostings,loadPosting,parsePosting} from './read-posting.mjs'
import {blankJob,previewImport,workspace,saveJob} from './workflow.mjs'
import {sampleProfile,sampleJobs} from './sample-data.mjs'
import {planDraft,writingInput,compose} from './tailor.mjs'

const id='123abcde-4321-4567-aaaa-123456789abc'
const url='https://www.dice.com/job-detail/'+id
const src=publicPosting(url)
const job={...blankJob(),...sampleJobs[0],url,description:'Source summary\nMaintain reporting and analytics dashboards.'}
const text=sampleJobs[0].description.repeat(6)
const page=(overrides={})=>'<script type="application/ld+json">'+JSON.stringify({'@graph':[{
  '@type':'JobPosting',identifier:{value:id},title:job.title,hiringOrganization:{name:job.company},
  description:'<p>'+text+'</p><style>hidden</style>',qualifications:'<ul><li>Reporting &amp; SQL</li></ul>',...overrides
}]})+'</script>'
const result=parsePosting(src,page())
const row=extra=>previewImport(JSON.stringify({company:job.company,title:job.title,url,...extra}),[])[0].job

test('imports full text ahead of the summary, and distinguishes unlabeled text from a known summary',()=>{
  const full=row({description:'Brief',full_job_description:text,description_capture_status:'summary only',requirements:'Additional proficiency'})
  assert.equal(descriptionKind(full),'full')
  assert.equal(full.sourceSummary,'Brief')
  assert.ok(full.description.startsWith(text)&&full.description.endsWith('Additional proficiency'))
  assert.equal(descriptionKind(row({job_description_summary:text})),'summary')
  assert.equal(descriptionKind(row({description:text})),'unknown')
  assert.equal(descriptionKind(row({description:'Short'})),'short')
  assert.equal(descriptionKind(row({})),'empty')
  assert.equal(descriptionKind(job),'summary')
})
test('normalizes public links and never forwards an arbitrary host, query, credential or port',async()=>{
  assert.equal(publicPosting(url+'?email=private#test').target,url)
  assert.equal(publicPosting('https://boards.greenhouse.io/team/jobs/12?ref=e').target,'https://boards-api.greenhouse.io/v1/boards/team/jobs/12')
  assert.equal(publicPosting('https://jobs.lever.co/team/'+id+'/apply').target,'https://api.lever.co/v0/postings/team/'+id+'?mode=json')
  let contacted=false
  for(const invalid of [url.replace('https','http'),url.replace('www.','a@www.'),url.replace('.com','.com.invalid'),url.replace('.com','.com:8000'),url+'/apply','https://www.dice.com/search','https://invalid.example/job/'+id,null]){
    assert.equal(publicPosting(invalid),null)
    await assert.rejects(loadPosting(invalid,()=>{contacted=true}))
  }
  assert.equal(contacted,false)
})
test('Built In, LinkedIn and Ashby read only a single public job path without tracking or redirects',async()=>{
  const cases=[
    ['https://www.builtin.com/job/bi-developer/765432','https://builtin.com/job/bi-developer/765432','builtin'],
    ['https://linkedin.com/jobs/view/analyst-at-example-987654','https://www.linkedin.com/jobs/view/analyst-at-example-987654','linkedin'],
    ['https://jobs.ashbyhq.com/example/'+id+'/application','https://jobs.ashbyhq.com/example/'+id,'ashby']
  ]
  for(const [link,clean,provider] of cases){
    const input=link+'/?tracking=private#ignore'
    assert.equal(publicPosting(input).provider,provider)
    const result=await loadPosting(input,async (target,options)=>{
      assert.equal(target,clean)
      assert.equal(options.credentials,'omit')
      assert.equal(options.redirect,'manual')
      return new Response(page({url:clean}),{headers:{'Content-Type':'text/html'}})
    })
    assert.equal(result.url,clean)
    assert.equal(result.title,job.title)
    let calls=0
    await assert.rejects(loadPosting(input,async()=>{calls++;return Response.redirect(clean+'/login')}))
    assert.equal(calls,1)
  }
  assert.equal(publicPosting('https://www.linkedin.com/jobs/view/12345/').id,'12345')
  for(const link of ['https://builtin.com/jobs', 'https://builtin.com/job/analyst/abc',
    'https://www.linkedin.com/jobs/search?currentJobId=987654','https://linkedin.com/jobs/view/company',
    'https://jobs.ashbyhq.com/example/'+id+'/login','https://jobs.ashbyhq.com/example/123',
    'https://jobs.ashbyhq.com.invalid/example/'+id,'https://builtin.com/login?next=/job/title/123']){
    assert.equal(publicPosting(link),null)
  }
})
test('public board results require job identity and reject conflicting providers, tenants and canonical URLs',()=>{
  const built=publicPosting('https://builtin.com/job/analytics/bi-developer/765432')
  const linked=publicPosting('https://www.linkedin.com/jobs/view/765432')
  const ashby=publicPosting('https://jobs.ashbyhq.com/example/'+id)
  const canonical=url=>'<link rel="canonical" href="'+url+'">'
  assert.throws(()=>parsePosting(built,page({identifier:null})))
  assert.throws(()=>parsePosting(built,page({identifier:{value:765431}})))
  assert.throws(()=>parsePosting(built,page({url:linked.url})))
  assert.throws(()=>parsePosting(linked,canonical(linked.url+'1')+page({url:linked.url})))
  assert.throws(()=>parsePosting(ashby,page({url:ashby.url.replace('/example/','/other/')})))
  assert.throws(()=>parsePosting(built,page({url:built.url})+page({url:built.url})))
  assert.equal(parsePosting(built,page({identifier:{value:765432}})).url,built.url)
  assert.equal(parsePosting(linked,canonical(linked.url)+page({identifier:null})).url,linked.url)
})
test('extracts explicit pay, work locations and requisitions without guessing missing pay units',()=>{
  const baseSalary={currency:'USD',value:{unitText:'YEAR',minValue:105000,maxValue:130000}}
  const posted=parsePosting(src,page({baseSalary,jobLocationType:'TELECOMMUTE',
    applicantLocationRequirements:{name:'United States'},
    jobLocation:[{address:{addressLocality:'Orlando',addressRegion:'FL',addressCountry:{name:'US'}}}]}))
  assert.equal(posted.location,'Remote · United States · Orlando, FL, US')
  assert.equal(posted.pay,'$105,000–$130,000/year')
  assert.equal(posted.reqId,id)
  for(const salary of [{...baseSalary,currency:'CAD'}, {currency:'USD',value:{value:50000}},
    {currency:'USD',value:{unitText:'YEAR',minValue:90000,maxValue:80000}},null]){
    assert.equal(parsePosting(src,page({baseSalary:salary})).pay,undefined)
  }
  const gh=publicPosting('https://job-boards.greenhouse.io/example/jobs/123')
  const green=parsePosting(gh,JSON.stringify({id:123,title:job.title,company_name:job.company,
    location:{name:'Remote'},requisition_id:'ABC-123',content:text}))
  assert.equal(green.location,'Remote')
  assert.equal(green.reqId,'ABC-123')
  const lever=publicPosting('https://jobs.lever.co/example/'+id)
  const remote=parsePosting(lever,JSON.stringify({id,text:job.title,hostedUrl:lever.url,description:text,
    categories:{location:'Orlando, FL'},workplaceType:'hybrid',salaryRange:{currency:'USD',min:55,max:65,interval:'hour'}}))
  assert.equal(remote.location,'Orlando, FL · hybrid')
  assert.equal(remote.pay,'$55–$65/hour')
})
test('checks membership independently from credential-free posting requests',async()=>{
  const base='https://workspace.example',auth='Bearer test.member.example'
  const fake=body=>async(link,opts)=>{
    assert.equal(link,base+'/rest/v1/members?select=id&limit=1')
    assert.equal(opts.headers.Authorization,auth)
    assert.equal(opts.redirect,'error')
    return Response.json(body)
  }
  assert.equal(await canReadPostings(base,'key','',fake([{id:'1'}])),false)
  assert.equal(await canReadPostings(base,'key',auth,fake([])),false)
  assert.equal(await canReadPostings(base,'key',auth,fake([{id:'1'}])),true)
  const found=await loadPosting(url+'?ref=secret',async(link,opts)=>{
    assert.equal(link,url)
    assert.deepEqual(Object.keys(opts.headers),['Accept'])
    assert.equal(opts.credentials,'omit')
    assert.equal(opts.redirect,'manual')
    return new Response(page(),{headers:{'content-type':'text/html'}})
  })
  assert.match(found.description,/Reporting & SQL/)
  assert.doesNotMatch(found.description,/hidden|<p>/)
})
test('rejects unavailable, ambiguous, expired, mismatched, truncated and oversized sources',async()=>{
  for(const invalid of [page()+page(),page({identifier:{value:'different'}}),page({validThrough:'2000-01-01'}),page({description:'Excerpt'}),page({description:text+'…',qualifications:''}),'Not a posting'])assert.throws(()=>parsePosting(src,invalid))
  for(const res of [Response.redirect(url),new Response('',{status:403}),new Response(page()),new Response('a'.repeat(2500001),{headers:{'Content-Type':'text/html'}})]){
    await assert.rejects(loadPosting(url,async()=>res))
  }
})
test('retains requirements outside the description element and ignores scripts',()=>{
  const nx=publicPosting('https://jobs.nexteraenergy.com/job/sample/123/')
  const html='<div class="job" itemtype="https://schema.org/JobPosting"><span itemprop="title">Analyst</span><span itemprop="description">'+text+'</span><p>Required Qualifications</p><ul><li>SQL</li></ul><script>ignore</script></div>'
  assert.match(parsePosting(nx,html).description,/Required Qualifications[\s\S]*SQL$/)
  const rh=publicPosting('https://www.roberthalf.com/us/en/job/city/analyst/abc')
  assert.throws(()=>parsePosting(rh,page()))
  const blocks='<div data-testid="job-details-description">'+text+'</div><div data-testid="job-details-requirements">&lt;p&gt;Required SQL&lt;/p&gt;</div>'
  assert.match(parsePosting(rh,page()+blocks).description,/Required SQL$/)
})
test('rejects role and employer changes, preserves the previous source, and keeps pasted text distinct',()=>{
  for(const mismatch of [{company:job.company+' Other'},{title:'Other'},{url:url+'-2'}]){
    assert.equal(fitsJob(job,{...result,...mismatch}),false)
    assert.throws(()=>capturePosting(job,{...result,...mismatch}))
  }
  assert.throws(()=>capturePosting({...job,description:text},result))
  assert.throws(()=>pastePosting(job,'Short'))
  assert.throws(()=>pastePosting(job,'Source summary '+text))
  const pasted=pastePosting(job,text)
  assert.equal(pasted.postingInfo.kind,'pasted')
  assert.equal(pasted.sourceSummary,job.description)
  assert.equal(descriptionKind(pasted),'full')
})
test('saving a retrieved posting alone leaves the existing approved draft and versions intact',()=>{
  const data=saveJob(workspace(),{...job,resume:'Original résumé'},'Reviewer','approve')
  const old=data.jobs[0]
  const updated=capturePosting(old,result)
  const saved=saveJob(data,updated,'Reviewer').jobs[0]
  assert.equal(saved.description,result.description)
  assert.equal(saved.sourceSummary,old.description)
  assert.equal(saved.status,'Approved')
  assert.deepEqual(saved.versions,old.versions)
  assert.equal(saved.resume,old.resume)
  assert.equal(old.description,job.description)
  assert.throws(()=>capturePosting(saved,result))
})
test('uses the full text for matching and writing and records the basis of the new draft',()=>{
  const summary=planDraft(sampleProfile,job)
  assert.ok(summary.checks.includes(summaryWarning))
  const full=capturePosting(job,{...result,description:text.repeat(10)+'\nFinal requirement'})
  const plan=planDraft(sampleProfile,full)
  assert.ok(!plan.checks.includes(summaryWarning))
  assert.match(writingInput(full,plan).description,/Final requirement$/)
  assert.equal(compose(sampleProfile,full,plan,null,'Evidence match').trace.descriptionKind,'full')
})
