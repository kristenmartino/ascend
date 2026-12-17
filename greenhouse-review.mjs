// Review only. A rendered Greenhouse board can ask for phone country in
// addition to its public questions. Never infer it from a phone prefix.
// No field values, free-text answers or credentials enter the page.
import {createHash} from 'node:crypto'
const positive=/thank you for (?:applying|your application|submitting your application)|(?:your )?application (?:has been |was )?(?:successfully )?(?:received|submitted)|we(?: have|['’]ve)? received your application/i
const priorReceipt=positive.source

function inspectForm(meta){
  const norm=s=>String(s||'').toLowerCase().replace(/\bsr\.?\b/g,'senior').replace(/[^a-z0-9]+/g,' ').trim()
  const visible=el=>!!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'
  if(location.href!==meta.url)return {reason:'changed'}
  const pageText=document.body?.innerText||''
  // These inspectors execute in the page, outside the module scope.
  const notice=pageText.replace(/if you(?: have|['’]ve)? (?:already|previously) (?:applied|submitted)|sign in to apply faster|already applied\s*\?|until (?:the |this )?(?:job|position) is filled/gi,'')
  if(/\byou(?: have|['’]ve)? (?:already|previously) (?:applied|submitted)|^already (?:applied|submitted)\b/im.test(notice))return {reason:'prior'}
  if(/application (?:is )?closed|no longer accepting applications|(?:job|posting|position) (?:has been |has |is )?(?:closed|expired|filled|no longer available)/i.test(notice))return {reason:'closed'}
  if(/(?:sign in|log in|login|create (?:an |your )?account) (?:to your account )?to (?:apply(?! faster)|continue (?:your |the )?application)|session (?:has )?expired,? sign in again/i.test(notice)||
    [...document.querySelectorAll('input[type=password]')].some(visible))return {reason:'login'}
  if(/verify (?:that )?(?:you are|you['’]re) human|complete the captcha|security verification|checking if the site connection is secure|confirm you are not a robot/i.test(notice))return {reason:'verification'}
  if(/already (?:applied|submitted)|no longer accepting|job (?:has been |is )?(?:closed|expired|filled)|sign in to apply faster/i.test(notice))return {reason:'changed'}
  if(meta.provider!=='greenhouse')return {reason:'changed'}
  const form=document.querySelector('form#application-form')
  if(!form||!visible(form)||(form.action||location.href)!==meta.url)return {reason:'changed'}
  if(meta.priorReceipt){
    const content=document.body.cloneNode(true)
    content.querySelectorAll('script,style').forEach(el=>el.remove())
    if(new RegExp(meta.priorReceipt,'i').test(content.textContent.replace(/\s+/g,' ')))return {reason:'prior'}
  }
  const heading=document.querySelector('h1')
  if(!heading||norm(heading.innerText)!==norm(meta.title))return {reason:'changed'}
  const text=form.innerText
  if(/no longer accepting/i.test(text))return {reason:'closed'}
  if(/by (?:clicking|applying|submitting).{0,100}(?:agree|accept|consent|authorize)/i.test(pageText.replace(/\s+/g,' ')))return {reason:'consent'}
  if([...form.querySelectorAll('iframe[title*="challenge" i],iframe[title*="captcha" i]')].some(el=>visible(el)&&el.clientHeight>64))return {reason:'verification'}
  const fields={first:'#first_name',last:'#last_name',email:'#email',phone:'#phone'}
  const resume=form.querySelector('input#resume[type=file]')
  const cover=form.querySelector('input#cover_letter[type=file]')
  const submit=form.querySelector('button[type=submit]')
  if(!submit||!visible(submit)||submit.form!==form||submit.hasAttribute('formaction'))return {reason:'changed'}
  const caption=submit.innerText
  if(!/^submit (your )?application$/i.test(caption.trim()))return {reason:'changed'}
  if(!resume||resume.type!=='file'||resume.disabled||resume.form!==form)return {reason:'changed'}
  for(const selector of Object.values(fields)){
    const input=form.querySelector(selector)
    if(!input||!visible(input)||input.disabled||input.readOnly||!['tel','email','text'].includes(input.type)||input.form!==form)return {reason:'changed'}
  }
  if([...form.querySelectorAll('input[type=checkbox]:checked,input[type=radio]:checked')].some(visible))return {reason:'questions'}
  if(cover&&cover.form!==form)return {reason:'changed'}
  if(cover?.required&&!meta.withLetter)return {reason:'letter'}
  const letter=!!(meta.withLetter&&cover&&!cover.disabled)
  return {letter}
}
// Executed in a new signed-out tab. Return control metadata only.
function questionControls(){
  const form=document.querySelector('form#application-form')
  if(!form)return {reason:'changed'}
  const fields=[],controls=[...form.elements]
  const basics=['first_name','last_name','email','phone','resume','cover_letter']
  for(const el of controls){
    const key=el.id
    if(el.disabled||el.type==='hidden'||basics.includes(key)||!['INPUT','SELECT','TEXTAREA'].includes(el.tagName))continue
    const caption=el.labels?.[0]?.innerText||el.getAttribute('aria-label')||el.placeholder||''
    if(!el.required&&el.getAttribute('aria-required')!=='true'&&!/[✱*]\s*$/.test(caption)&&!el.closest('.required-field'))continue
    if(!key&&el.getAttribute('aria-hidden')==='true'&&el.parentElement?.querySelector('input[role=combobox][id]'))continue
    const label=caption.replace(/\s+/g,' ').replace(/[✱*]\s*$/,'').trim()
    if(!label||label.length>700||el.readOnly||!el.getClientRects().length||getComputedStyle(el).visibility==='hidden'||
       el.getAttribute('role')!=='combobox'||!key||el.tagName!=='INPUT')return {reason:'questions'}
    const dial=key==='country'
    fields.push({key,kind:dial?'dial':'combo',label:dial?'Phone country code':label,
      choices:dial?['United States +1']:[],blocked:false,limit:el.maxLength>0?el.maxLength:2500})
  }
  // Pin transport names and control shape, without collecting field contents.
  const layout=controls.map(el=>[el.tagName,el.id,el.name,el.type,!!el.required,
    !!el.disabled,!!el.readOnly,el.getAttribute('aria-required'),el.getAttribute('formaction'),
    el.type==='file'?el.accept:'',el.multiple===true])
  return {fields,layout:[form.action,form.method,form.enctype,layout]}
}


const normalize=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase()
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const check=ok=>{if(!ok)throw Error('Recheck this form')}
const manual={reason:'questions'}
const optional=new Set(['gender','race','veteran_status'])
function validate(record){
  check(Array.isArray(record.compliance)&&record.compliance.length>0)
  const seen=new Set()
  for(const group of record.compliance){
    check(group.type==='eeoc'&&!group.required&&Array.isArray(group.questions)&&group.questions.length)
    for(const q of group.questions){
      check(q.required===false&&q.fields?.length===1)
      const field=q.fields[0]
      check(optional.has(field.name)&&!field.required&&!seen.has(field.name))
      seen.add(field.name)
    }
  }
  check(!record.demographic_questions&&!(record.location_questions||[]).some(q=>q.required!==false))
  check((record.data_compliance||[]).every(d=>d.type==='gdpr'&&d.requires_consent===false&&
    d.requires_processing_consent===false&&d.requires_retention_consent===false&&!d.demographic_data_consent_applies))
}

// Observe unselected menus in a disposable, signed-out page. Down opens a
// menu. Escape closes it. No selection, typing, files or form submission.
export async function visibleMenus(page,url){
  check(page.url()===url)
  const read=()=>page.evaluate(questionControls)
  const before=await read()
  check(before.fields?.length===3&&before.fields.every(f=>!f.blocked))
  const menus=[]
  for(const field of before.fields){
    check(['combo','dial'].includes(field.kind)&&/^(country|question_\d+)$/.test(field.key))
    const selected=await page.evaluate(id=>{
      const el=document.getElementById(id)
      if(!el||el.form!==document.querySelector('form#application-form')||el.getAttribute('role')!=='combobox')return false
      el.focus()
      return document.activeElement===el
    },field.key)
    check(selected)
    try{
      const opened=id=>{
        const el=document.getElementById(id)
        return !!document.getElementById(el?.getAttribute('aria-controls'))?.querySelector('[role=option]')
      }
      // The page can finish loading before its menu handlers are attached.
      for(let i=0;i<2;i++){
        await page.focus('#'+field.key)
        check(await page.evaluate(id=>document.activeElement?.id===id,field.key))
        if(!await page.evaluate(opened,field.key))await page.keyboard.press('ArrowDown')
        if(await page.waitForFunction(opened,{timeout:1300},field.key).catch(()=>null))break
      }
      check(!!(await page.evaluate(id=>document.getElementById(id).getAttribute('aria-controls'),field.key)))
      const choices=await page.evaluate(id=>{
        const el=document.getElementById(id)
        const menu=document.getElementById(el.getAttribute('aria-controls'))
        return [...menu.querySelectorAll('[role=option]')].filter(n=>n.getClientRects().length&&n.getAttribute('aria-disabled')!=='true')
          .map(n=>n.innerText.replace(/\s+/g,' ').trim())
      },field.key)
      menus.push({...field,choices})
    }finally{await page.keyboard.press('Escape')}
  }
  check(page.url()===url&&same(before,await read()))
  return {url,menus,layout:before.layout}
}

export function privateMenuReview(target,job,record,view,parse){
  try{
    validate(record)
    check(view.url===target.url&&view.layout[0]===target.url&&view.menus.length===3)
    // Only explicitly optional EEOC fields can be omitted. Retain their
    // presence in the digest. The original page is never submitted here.
    const base=parse(target,job,{...record,compliance:undefined})
    check(base.screen&&!base.blocked&&base.questions.length===2)
    const dial=view.menus[0]
    check(dial.kind==='dial'&&dial.key==='country'&&!dial.blocked&&dial.choices.length>=2&&dial.choices.length<=320)
    const names=dial.choices.map(normalize)
    check(names.every(v=>v&&v.length<200)&&new Set(names).size===names.length)
    const us=dial.choices.filter(v=>/^United States\s*\+1$/.test(v))
    check(us.length===1)
    for(const [i,q] of base.questions.entries()){
      const m=view.menus[i+1]
      check(!m.blocked&&!m.personal&&m.kind==='combo'&&m.key===q.key&&normalize(m.label)===normalize(q.label)&&
        q.kind==='select-one'&&same(m.choices,q.choices)&&same(q.choices,['Yes','No']))
    }
    const digest=createHash('sha256').update(JSON.stringify(['menu-review-v1',base.digest,record.compliance,view])).digest('hex')
    // This US-only review supports a single explicitly selected phone region.
    // An empty choice remains unanswered. Never default to an affirmative.
    return {...base,digest,reviewOnly:true,questions:[{key:'country',kind:'select-one',label:'Phone country code',
      choices:us,limit:200,usPhoneOnly:true},...base.questions]}
  }catch{return manual}
}

// Strictly public, no applicant session, bearer, credentials, POST or redirects.
// The check-form route uses this only for the private draft editor.
export async function menuInspection(target,job,record,parse,launch){
  let browser
  try{
    validate(record)
    const base=parse(target,job,{...record,compliance:undefined})
    if(!base.screen||base.questions.length!==2||base.questions.some(q=>q.kind!=='select-one'))return manual
    browser=await launch()
    const page=await browser.newPage()
    await page.setBypassServiceWorker(true)
    await page.setRequestInterception(true)
    page.on('request',request=>{
      const u=new URL(request.url())
      const ok=request.method()==='GET'&&!u.username&&!u.password&&
        (request.isNavigationRequest()?!request.redirectChain().length&&request.frame()===page.mainFrame()&&u.href===target.url:
          u.origin==='https://job-boards.cdn.greenhouse.io'&&['script','stylesheet','font','fetch'].includes(request.resourceType()))
      void (ok?request.continue():request.abort()).catch(()=>{})
    })
    const r=await page.goto(target.url,{waitUntil:'domcontentloaded',timeout:12000})
    check(r?.ok()&&page.url()===target.url)
    await page.waitForSelector('form#application-form',{timeout:4500})
    await page.waitForFunction(()=>document.readyState==='complete',{timeout:4500})
    await page.waitForFunction(()=>document.querySelector('#country[role=combobox]')&&
      document.querySelectorAll('input[role=combobox][id^=question_]').length>=2,{timeout:3500})
    // Initial rendering and hydration can use different accessibility IDs.
    // Require a stable, complete layout before opening a country menu.
    const read=()=>page.evaluate(questionControls)
    let stable=await read(),ready=false
    for(let pass=0;pass<4;pass++){
      await new Promise(resolve=>setTimeout(resolve,700))
      const next=await read()
      if(same(next,stable)&&next.fields?.length===3){ready=true;break}
      stable=next
    }
    check(ready)
    const verified=await page.evaluate(inspectForm,{...target,title:job.title,priorReceipt,withLetter:job.hasLetter})
    if(verified.reason)return {reason:verified.reason}
    check(!!verified.letter===base.letter)
    const view=await visibleMenus(page,target.url)
    const final=await page.evaluate(inspectForm,{...target,title:job.title,priorReceipt,withLetter:job.hasLetter})
    if(final.reason||final.letter!==verified.letter)return {reason:final.reason||'changed'}
    return privateMenuReview(target,job,record,view,parse)
  }catch{return manual}
  finally{if(browser)await browser.close().catch(()=>{})}
}
