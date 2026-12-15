import test from 'node:test'
import assert from 'node:assert/strict'
import {drive} from './employer-browser.mjs'
import {screenPage} from './employer-questions.mjs'
import {inspectJob} from './check-form.mjs'
import {reviewRow,checkSelection,candidates} from './daily.mjs'
import {reserve} from './delivery.mjs'
import {screenStatus,reusableKey,reuseAnswers,privateStep,currentProof} from './screening.mjs'
import {saveJob,workspace,blankJob} from './workflow.mjs'
const actor='reviewer@example.org',email='alex@example.org'
const role={...blankJob(),title:'Analyst',company:'Northwind',url:'https://job-boards.greenhouse.io/example/jobs/1234',
 description:'Review monthly trends and model customer revenue. '.repeat(15),descriptionKind:'full',
 resume:'ALEX TAYLOR\nOrlando, FL · 202.555.0100 · alex@example.org\n\nEXPERIENCE\n'+'• Reporting projects\n'.repeat(14)}
const saved=saveJob(workspace(),role,actor,'approve')
const job={...saved.jobs[0],dispatch:{id:'prior',state:'manual',reason:'questions',version:1}}
const data={...saved,jobs:[job]}
const work={key:'q1',kind:'combo',label:'Are you legally authorized to work in the United States?',choices:['Yes','No']}
const pay={key:'q2',kind:'text',label:'What is your expected compensation?',choices:[]}
const report={screen:true,digest:'7'.repeat(64),at:Date.now(),questions:[work,pay],answers:['Yes','100000'],confirmed:true}
test('13 stopped roles can be checked without retrying the confirmed or uncertain one',async()=>{
  let calls=0
  for(const reason of ['questions','changed','uncertain','confirmed','running']){
    const manual=['questions','changed'].includes(reason)
    const j={...job,dispatch:{reason,state:manual?'manual':reason}}
    const db={...data,jobs:[j]}
    const store={read:async()=>({revision:4,data:db})}
    const result=await inspectJob(store,{id:j.id,version:1,revision:4},null,async(target,identity)=>{
      assert(!JSON.stringify(identity).includes(email))
      calls++
      return report
    })
    assert.equal(result.status,manual?200:422)
    assert.equal(candidates(db).length,manual?1:0)
  }
  assert.equal(calls,2)
})
test('only a fresh, completed, confirmed form unlocks delivery for the same saved version',()=>{
  const complete=reviewRow(data,job,email,report)
  assert(complete.input,complete.issue)
  assert.equal(reserve(data,complete.input,actor).run.answerCount,2)
  assert.equal(job.dispatch.state,'manual')
  assert.throws(()=>reserve(data,{...complete.input,screen:null},actor))
  for(const check of [null,{}, {...report,at:0},{...report,confirmed:false},{...report,blocked:'Confirm consent'},{...report,answers:['N/A','']},{...report,answers:['Yes']}]){
    assert(!reviewRow(data,job,email,check).input)
  }
  assert(!reviewRow(saved,saved.jobs[0],email).input)
  assert.throws(()=>checkSelection(data,[{...complete,check:{...report,answers:['No','99000']}}]))
  assert(!currentProof({...complete.input.screen,answers:['x'.repeat(2300),'a'.repeat(1000)]}))
})
test('reuse is opt-in and never includes compensation, consent, or prior-employer questions',()=>{
  assert.equal(reusableKey(work),'workUS')
  assert.equal(reusableKey(pay),'')
  assert.equal(reusableKey({...work,label:'Will you now or in the future require sponsorship?'}),'sponsorBoth')
  for(const label of ['Are you authorized to work in Canada?','Are you not authorized to work in the United States?', 'Are you authorized to work in the US? Without sponsorship?', 'Will you now or in the future be able to work without sponsorship?','Are you legally authorized to work in the United States without sponsorship?','Are you an employee of our company?','Do you agree to SMS alerts?','Preferred pronouns'])assert(!reusableKey({...work,label}))
  for(const label of ['SMS consent','Privacy policy acknowledgement','Social security number','Do you agree to a background check?'])assert(privateStep(label))
  const next=reuseAnswers({...report,confirmed:false,answers:['','']},{workUS:'Yes'})
  assert.deepEqual(next.report.answers,['Yes',''])
  assert(!screenStatus(next.report).proof)
  assert.equal(reuseAnswers(report,{workUS:'No'}).added,0)
})
test('recheck, answer and submit on private Greenhouse and Lever fixtures only',{skip:!process.env.ASCEND_TEST_CHROME},async()=>{
  const {default:puppeteer}=await import('puppeteer-core')
  const b=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,pipe:true,headless:true,
    args:process.env.ASCEND_TEST_SINGLE_PROCESS==='1'?['--no-sandbox','--single-process','--disable-gpu','--no-zygote']:['--disable-gpu']})
  try{
    for(const provider of ['greenhouse','lever']){
      const page=await b.newPage(),url='https://fixture.invalid/job/'
      const meta={provider,url,title:'Analyst'}
      const lever=provider==='lever'
      const name=lever?'<label>Full name<input name="name" required></label>':'<input id="first_name" required><input id="last_name" required>'
      const extra=lever?'<li class="application-question"><div class="application-label">Current company ✱</div><input name="org" required></li>'+
       '<li class="application-question"><div class="application-label">Do you need sponsorship? ✱</div><label><input type="radio" name="cards[first]" value="Yes" required>Yes</label><label><input type="radio" name="cards[first]" value="No" required>No</label></li>':
       '<div class="select-shell"><label for="country">Country*</label><div><div class="chosen"></div><div><input role="combobox" id="country" aria-required="true" aria-controls="opts"></div></div><input aria-hidden="true" style="opacity:0" required></div>'+
       '<div id="opts" hidden><div role="option">United States+1</div></div><label>Dashboard example*<textarea id="question_1" required></textarea></label>'
      const html=(lever?'<h2>Analyst</h2>':'<h1>Analyst</h1>')+'<form id="application-form" method="post" action="/job/">'+name+
       '<input name="email" id="email" required><input name="phone" id="phone" required><input type="file" name="resume" id="resume" required>'+extra+
       '<button id="btn-submit" type="submit">Submit application</button></form><script>'+
       'if(document.querySelector("#country")){country.onkeydown=e=>{opts.hidden=e.key!=="ArrowDown"};opts.firstChild.onclick=()=>{document.querySelector(".chosen").textContent=opts.firstChild.innerText;document.querySelector(".select-shell input[required]").value="1"; opts.hidden=true}}'+
       'document.forms[0].onsubmit=async e=>{e.preventDefault();if(!document.querySelector("#resume").files.length)return;const value=document.querySelector("#question_1")?.value||document.querySelector("input:checked")?.value;if(value!=="Example"&&value!=="No")return;const r=await fetch("/job/",{method:"POST",body:"fixture"});document.body.innerHTML=await r.text()}</script>'
      let posts=0
      await page.setRequestInterception(true)
      page.on('request',r=>{
        if(r.url()!==url)return void r.abort()
        if(r.method()==='POST')posts++
        void r.respond({contentType:'text/html',body:posts?'<main>Thank you for applying!</main>':html})
      })
      await page.goto(url,{waitUntil:'domcontentloaded'})
      const scan=await screenPage(page,meta)
      assert.equal(scan.questions.length,2,JSON.stringify(scan))
      const answers=lever?['Example','No']:['United States +1','Example']
      const screen=screenStatus({...scan,answers,confirmed:true}).proof
      assert(screen,JSON.stringify(scan))
      const docs={first:'Alex',last:'Taylor',email,phone:'2025550100',company:'Example',resume:role.resume}
      const noop=async()=>{}
      assert.equal((await drive(page,{...meta,screen:{...screen,digest:'1'.repeat(64)}},docs,noop)).reason,'changed')
      assert.equal(await page.evaluate(()=>document.querySelector('#email').value),'')
      assert.equal(posts,0)
      const result=await drive(page,{...meta,screen},docs,noop)
      assert.equal(result.reason,'confirmed',provider+' '+JSON.stringify(result))
      assert.equal(posts,1)
      await page.close()
    }
  }finally{await b.close()}
})
