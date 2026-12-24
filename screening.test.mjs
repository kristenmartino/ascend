import {fictional} from './history/fictional.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {drive,inspectForm} from './employer-browser.mjs'
import {screenPage} from './employer-questions.mjs'
import {inspectJob} from './check-form.mjs'
import {reviewRow,checkSelection,candidates} from './daily.mjs'
import {restrictDelivery} from './receipt-evidence.mjs'
import {reserve} from './delivery.mjs'
import {screenStatus,reusableKey,reuseAnswers,privateStep,currentProof} from './screening.mjs'
import {saveJob,workspace,blankJob} from './workflow.mjs'
const actor='reviewer@example.org',email='alex@example.org'
const role={...blankJob(),title:'Analyst',company:'Northwind',url:'https://job-boards.greenhouse.io/example/jobs/1234',
 description:'Review monthly trends and model customer revenue. '.repeat(15),descriptionKind:'full',
 resume:'ALEX TAYLOR\nOrlando, FL · 202.555.0100 · alex@example.org\n\nEXPERIENCE\n'+'• Reporting projects\n'.repeat(14)}
const saved=saveJob(workspace(),role,actor,'approve')
const job={...saved.jobs[0],dispatch:{id:'prior',state:'manual',reason:'questions',version:1}}
const data=fictional({...saved,jobs:[job]})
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
    assert.equal(candidates(db).length,0)
  }
  assert.equal(calls,2)
})
test('a fresh form permits first delivery only and never retries a manual stop',()=>{
  const clean=fictional({...saved})
  const complete=reviewRow(clean,clean.jobs[0],email,report)
  assert(complete.input,complete.issue)
  assert.equal(reserve(clean,complete.input,actor).run.answerCount,2)
  assert(!reviewRow(data,job,email,report).input)
  assert.throws(()=>reserve(data,complete.input,actor))
  assert.throws(()=>checkSelection(data,[complete]))
  assert.equal(job.dispatch.state,'manual')
  assert.throws(()=>reserve(data,{...complete.input,screen:null},actor))
  for(const check of [null,{}, {...report,at:0},{...report,confirmed:false},{...report,blocked:'Confirm consent'},{...report,answers:['N/A','']},{...report,answers:['Yes']}]){
    assert(!reviewRow(clean,clean.jobs[0],email,check).input)
    assert(!reviewRow(data,job,email,check).input)
  }
  assert(!reviewRow(saved,saved.jobs[0],email).input)
  assert.throws(()=>checkSelection(clean,[{...complete,check:{...report,answers:['No','99000']}}]))
  assert(!currentProof({...complete.input.screen,answers:['x'.repeat(2300),'a'.repeat(1000)]}))
})
const processPrompt='Describe your experience translating complex business processes or operational needs into functional system requirements. What types of documentation have you created (e.g., user stories, workflows, data mappings, acceptance criteria)?'
test('documentation examples allow a narrative without authorizing reuse or approval',async()=>{
  const label=processPrompt
  const question={kind:'textarea',key:'process',label,choices:[]}
  assert.equal(privateStep(label),false)
  assert.equal(privateStep(label.replace('acceptance criteria','ACCEPTANCE  criteria')),false)
  assert.equal(reusableKey(question),'')
  const view={...report,questions:[question],answers:['A fictional workflow example.']}
  assert(!screenStatus({...view,confirmed:false}).proof)
  assert(screenStatus(view).proof)
  const inspect=async(fields)=>screenPage({evaluate:async()=>({fields,bindings:[]})},{provider:'greenhouse'})
  assert.equal((await inspect([question])).blocked,'')
  assert((await inspect([question,{...question,key:'other',label:'I agree to these terms.'}])).blocked)
  assert((await inspect([{...question,kind:'radio',choices:['I agree','No']}])).blocked)
})
test('actual acceptance requests and mixed documentation prompts remain held',()=>{
  const label=processPrompt
  for(const prompt of [
    'Acceptance of terms','Confirm acceptance criteria','Describe your acceptance of the offer.',
    'I agree. '+label,'I accept these terms. '+label,label+' Confirm acceptance.',
    label+' I consent to data processing.',label+' Sign below.',label+' I accept.',
    label.replace('workflows','workflows and certification of accuracy'),
    label.replace('data mappings','data mappings and my signature'),
    label.replace('acceptance criteria','acceptance criteria and the privacy policy'),
    label.replace('acceptance criteria','acceptance of terms')
  ]){
    assert(privateStep(prompt))
    assert(!screenStatus({...report,questions:[{kind:'textarea',label:prompt}],answers:['Example']}).proof)
  }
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
    args:['--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=<-loopback>','--disable-quic']})
  try{
    for(const [provider,native] of [['greenhouse',false],['lever',false],['lever',true]]){
      let page
      const url='https://fixture.invalid/job/'
      const meta={provider,url,title:'Analyst'}
      const lever=provider==='lever'
      const name=lever?'<label>Full name<input name="name" required></label>':'<input id="first_name" name="first_name" required><input id="last_name" name="last_name" required>'
      const extra=lever?'<li class="application-question"><div class="application-label">Current company ✱</div><input name="org" required></li>'+
       '<li class="application-question"><div class="application-label">Do you need sponsorship? ✱</div><label><input type="radio" name="cards[first]" value="Yes" required>Yes</label><label><input type="radio" name="cards[first]" value="No" required>No</label></li>':
       '<div class="select-shell"><label for="country">Country*</label><div><div class="chosen select__single-value"></div><div><input role="combobox" id="country" name="country" aria-required="true" aria-controls="opts"></div></div></div>'+
       '<div id="opts" hidden><div role="option">United States +1</div></div><label>Dashboard example*<textarea id="question_1" name="question_1" required></textarea></label>'
      const html=(lever?'<h2>Analyst</h2>':'<h1>Analyst</h1>')+'<form id="application-form" method="post" enctype="multipart/form-data" action="/job/">'+name+
       '<input name="email" id="email" required><input name="phone" id="phone" required><input type="file" name="resume" id="resume" required>'+extra+
       (native?'<input id="btn-submit" type="submit" value="Submit application">':
         '<button id="btn-submit" type="submit">Submit application</button>')+'</form><script>'+
       'if(document.querySelector("#country")){country.onkeydown=e=>{opts.hidden=e.key!=="ArrowDown"};opts.firstChild.onclick=()=>{document.querySelector(".chosen").textContent=opts.firstChild.innerText;country.value=opts.firstChild.innerText; opts.hidden=true}}'+
       'document.forms[0].onsubmit=async e=>{e.preventDefault();if(!document.querySelector("#resume").files.length)return;const value=document.querySelector("#question_1")?.value||document.querySelector("input:checked")?.value;if(value!=="Example"&&value!=="No")return;const r=await fetch("/job/",{method:"POST",body:new FormData(e.target)});document.body.innerHTML=await r.text()}</script>'
      let posts=0,body=html
      const load=async markup=>{
        await page?.close()
        page=await b.newPage()
        page.on('request',r=>{
          r.continue=async()=>{
            if(r.url()!==url)return r.abort()
            if(r.method()==='POST')posts++
            return r.respond({contentType:'text/html',body:r.method()==='POST'?'<main>Thank you for applying!</main>':markup})
          }
        })
        await restrictDelivery(page,url,r=>r.url()===url)
        await page.goto(url,{waitUntil:'domcontentloaded'})
      }
      await load(body)
      assert.deepEqual(await page.evaluate(inspectForm,{...meta,screened:true}),{letter:false})
      if(!lever){
        await page.evaluate(()=>document.forms[0].insertAdjacentHTML('beforeend','<input type="file" id="cover_letter" required>'))
        assert.equal((await page.evaluate(inspectForm,{...meta,screened:true})).reason,'letter')
        await page.evaluate(()=>document.querySelector('#cover_letter').remove())
      }
      const scan=await screenPage(page,meta)
      assert.equal(scan.questions.length,2,JSON.stringify(scan))
      const answers=lever?['Example','No']:['United States +1','Example']
      const screen=screenStatus({...scan,answers,confirmed:true}).proof
      assert(screen,JSON.stringify(scan))
      const docs={first:'Alex',last:'Taylor',email,phone:'2025550100',company:'Example',resume:role.resume}
      const noop=async()=>{}
      const guard=Object.assign(async()=>{},{final:noop,budget:{canSend:()=>true}})
      assert.equal((await drive(page,{...meta,screen:{...screen,digest:'1'.repeat(64)}},docs,noop,guard)).reason,'changed')
      assert.equal(await page.evaluate(()=>document.querySelector('#email').value),'')
      assert.equal(posts,0)
      if(native){
        const inspect=()=>page.evaluate(inspectForm,{...meta,screened:true})
        for(const [markup,reason] of [
          ['Sign in to apply','login'],['Verify you are human','verification'],
          ['You have already applied','prior'],['No longer accepting applications','closed'],
          [html.replace('</form>','By submitting, you agree to our terms</form>'),'consent'],
          [html.replace('type="submit"','type="text"'),'changed'],
          [html.replace('type="submit"','type="submit" formaction="/other"'),'changed'],
          [html.replace('type="submit"','type="submit" formmethod="get"'),'changed'],
          [html.replace('Submit application','Next'),'changed']
        ]){
          await load(markup)
          assert.equal((await inspect()).reason,reason)
        }
        await load(html.replace('Current company','Previous company'))
        assert.equal((await drive(page,{...meta,screen},docs,noop,guard)).reason,'changed')
        assert.equal(await page.evaluate(()=>document.querySelector('#email').value),'')
        assert.equal(posts,0)
      }
      await load(html)
      const result=await drive(page,{...meta,screen},docs,noop,guard)
      assert.equal(result.reason,'confirmed',provider+' '+JSON.stringify(result))
      assert.deepEqual(result.responses,scan.questions.map((q,i)=>({question:q.label,answer:answers[i]})))
      assert(result.contact.some(p=>p.answer===email))
      assert.equal(posts,1)
      if(native){
        // A pre-click upload and receipt-like text alone are not proof.
        posts=0
        await load(html)
        await page.evaluate(()=>{
          document.forms[0].onsubmit=e=>{
            e.preventDefault()
            document.body.innerHTML='<main>Thank you for applying!</main>'
          }
        })
        const upload=()=>page.evaluate(async()=>{await fetch('/job/',{method:'POST',body:'upload'}).catch(()=>{})})
        const held=await drive(page,{...meta,screen},docs,upload,guard)
        assert.equal(held.reason,'unverified')
        assert.equal(posts,0)
      }
      await page.close()
    }
  }finally{await b.close()}
})

import {draftAnswers} from './answer-drafts.mjs'
import {sampleProfile} from './sample-data.mjs'

const essay={kind:'textarea',label:'Describe a Power BI reporting project.',choices:[]}
const custom={company:role.company,url:role.url,match:essay.label,sources:['report'],text:'I built a Power BI report comparing sales with store targets.'}
const sourceProfile={...sampleProfile,contact:role.resume.split('\n').slice(0,2).join('\n'),screeningDrafts:[custom]}
const draftCheck=(questions)=>({screen:true,at:Date.now(),digest:'a'.repeat(64),questions,answers:questions.map(()=>'')})
test('suggestions respect the posting, source, input and approval boundary',async()=>{
  const input=draftCheck([essay,work,pay,{kind:'city',label:'Location (City)'},{kind:'textarea',label:'Describe your visa requirements.'},{...essay,personal:true}])
  const draft=await draftAnswers(role,input,sourceProfile)
  assert.deepEqual(draft.answers,[custom.text,'','','Orlando, FL','',''])
  assert(!screenStatus(draft).proof)
  assert.equal(input.answers[0],'')
  const manual={...draft,answers:['My edit','','','','',''],edited:{0:true,3:true}}
  const updated=await draftAnswers(role,manual,sourceProfile)
  assert.equal(updated.answers[0],'My edit')
  assert.equal(updated.answers[3],'')
  for(const changed of [{company:'Other'},{url:role.url+'0'},{resume:'ANOTHER PERSON'}])
    assert.notEqual((await draftAnswers({...role,...changed},input,sourceProfile)).answers[0],custom.text)
  for(const stop of [{liveTitle:'Different'},{confirmed:true},{reason:'expired'}]){
    const held={...input,...stop}
    assert.equal(await draftAnswers(role,held,sourceProfile),held)
  }
})
test('a skills menu requires an exact saved option and no consent or authorization is guessed',async()=>{
  const skill={label:'Which best describes your reporting experience?',kind:'combo',choices:['Built reports','Viewed reports']}
  const profile={...sourceProfile,screeningDrafts:[skill,work].map(q=>({...custom,match:q.label,text:q.choices[0]}))}
  const check=draftCheck([skill,{...skill,choices:['Other']},work,{...skill,blocked:true}])
  const next=await draftAnswers(role,check,profile)
  assert.deepEqual(next.answers,['Built reports','','',''])
  assert.equal(next.confirmed,false)
})
test('local model can rank evidence only, without candidate contacts or arbitrary generated claims',async()=>{
  const label='Describe a SQL or Power BI reporting project.'
  let seen=''
  const model={availability:async()=>'available',create:async()=>({prompt:async x=>{seen=x;return 'I won an award'},destroy(){}})}
  const draft=await draftAnswers(role,draftCheck([{...essay,label}]),sourceProfile,model)
  assert(seen.includes('Power BI'))
  assert(!seen.includes('alex@')&&!seen.includes('202.555'))
  assert(!draft.answers[0].includes('award'))
  assert.match(draft.answers[0],/SQL|Power BI/)
  assert(!screenStatus(draft).proof)
})
test('hydrated menus require real keyboard events and four year choices form one field',{skip:!process.env.ASCEND_TEST_CHROME},async()=>{
  const {default:puppeteer}=await import('puppeteer-core')
  const {fillScreen,checkDropdowns,questionControls}=await import('./employer-questions.mjs')
  const b=await puppeteer.launch({executablePath:process.env.ASCEND_TEST_CHROME,pipe:true,headless:true,args:['--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=<-loopback>','--disable-quic']})
  try{
    const page=await b.newPage()
    await page.setRequestInterception(true)
    page.on('request',r=>void r.abort())
    await page.setContent('<form id="application-form"><div class="select__control"><div class="select__single-value"></div><label>Reporting*<input id="knowledge" role="combobox" aria-required="true" aria-controls="items"></label></div><div id="items" hidden><div role="option">Built reports</div><div role="option">Viewed reports</div></div>'+
      '<fieldset id="question_129[]"><legend>How many years of experience? *</legend>'+['0-1','1-3','3-5','5+'].map((s,i)=>'<label><input type="checkbox" name="question_129[]" required id="choice'+i+'">'+s+' yrs of experience</label>').join('')+'</fieldset></form>'+
      '<script>knowledge.onkeydown=e=>{if(e.isTrusted)items.hidden=e.key!=="ArrowDown"};items.onclick=e=>{document.querySelector(".select__single-value").innerText=e.target.innerText;items.hidden=true};</script>')
    const meta={url:'https://fixture.invalid/job',provider:'greenhouse',title:'Analyst'}
    const scan=await screenPage(page,meta)
    assert(!scan.blocked)
    assert.deepEqual(scan.questions.map(q=>[q.kind,q.choices.length]),[['combo',2],['range',4]])
    const screen=screenStatus({...scan,answers:['Built reports','1-3 yrs of experience'],confirmed:true}).proof
    const filled=await fillScreen(page,{...meta,screen},async()=>{})
    assert(filled.answers)
    assert(await checkDropdowns(page,filled.answers))
    assert((await page.evaluate(questionControls,'greenhouse','verify',filled.answers)).ok)
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('input:checked')].map(e=>e.id)),['choice1'])
  }finally{await b.close()}
})
