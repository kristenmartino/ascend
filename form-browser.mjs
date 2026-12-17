import {createHash} from 'node:crypto'
import {validateMap,validCheck,normalizeLabel} from './assist.mjs'
import {makePdf,filename} from './application-pdf.mjs'
import {fitsJob} from './posting.mjs'
import {loadPosting} from './read-posting.mjs'

// Runs in a fresh, signed-out browser. The first pass has no applicant data.
// Indexes are scoped to a single form and its exact ordered control list.
export function inspectPublicForm(meta,approved=null){
  const norm=s=>String(s||'').replace(/\bsr\.?\b/ig,'senior').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
  const shown=e=>!!e?.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'
  const canonical=location.origin+location.pathname
  if(canonical!==meta.url||location.search||location.hash)return {reason:'changed'}
  const text=document.body?.innerText||''
  const matched=[...document.querySelectorAll('h1,h2,h3')].some(e=>shown(e)&&norm(e.innerText)===norm(meta.title))
  // These inspectors execute in the page, outside the module scope.
  const notice=text.replace(/if you(?: have|['’]ve)? (?:already|previously) (?:applied|submitted)|sign in to apply faster|already applied\s*\?|until (?:the |this )?(?:job|position) is filled/gi,'')
  if(/\byou(?: have|['’]ve)? (?:already|previously) (?:applied|submitted)|^already (?:applied|submitted)\b/im.test(notice))return {reason:'prior'}
  if(/application (?:is )?closed|no longer accepting applications|(?:job|posting|position) (?:has been |has |is )?(?:closed|expired|filled|no longer available)/i.test(notice))return {reason:'closed'}
  if(/(?:sign in|log in|login|create (?:an |your )?account) (?:to your account )?to (?:apply(?! faster)|continue (?:your |the )?application)|session (?:has )?expired,? sign in again/i.test(notice)||
    [...document.querySelectorAll('input[type=password]')].some(shown))return {reason:'login'}
  if(/verify (?:that )?(?:you are|you['’]re) human|complete the captcha|security verification|checking if the site connection is secure|confirm you are not a robot/i.test(notice))return {reason:'verification'}
  if(/already (?:applied|submitted)|no longer accepting|job (?:has been |is )?(?:closed|expired|filled)|sign in to apply faster/i.test(meta.inspection?notice:text))return {reason:'changed'}
  if(!matched)return {reason:'changed'}
  const forms=[...document.forms].filter(f=>shown(f)&&f.querySelector('input[type=file],input[type=email],input[autocomplete=email]'))
  if(forms.length!==1)return {reason:forms.length?'unverified':'interactive'}
  const f=forms[0]
  const controls=[...f.elements]
  if(controls.length>120||controls.some(c=>!f.contains(c)))return {reason:'unverified'}
  const needs=new Set()
  let consent=false,verification=false,unknown=false
  const questions=[[/consent|sms|opt in|permission|agree|authorize contact/,'Contact consent'],[/preferred/,'Preferred name'],[/country|county|address|postal|zip|state|city|province/,'Address or location'],[/work authorization|sponsor|right to work/,'Work authorization'],[/salary|compensation/,'Compensation'],[/linkedin|portfolio/,'Profile link'],[/referral|source|hear about/,'Referral source']]
  const fields=[],elements=[]
  for(const el of controls){
    if(el.disabled||['hidden','button','reset','submit','image','fieldset'].includes(el.type))continue
    const label=([...(el.labels||[])].map(l=>l.innerText).join(' ')||el.getAttribute('aria-label')||el.placeholder||'').trim()
    const required=el.required||el.getAttribute('aria-required')==='true'||label.includes('*')
    const name=norm(label)
    if(required){
      const question=questions.find(([pattern])=>pattern.test(name))
      if(question&&!/e ?mail/.test(name))needs.add(question[1])
    }
    if(el.type==='password')return {reason:'login'}
    if(el.type==='checkbox'||el.type==='radio'||el.tagName==='SELECT'||el.tagName==='TEXTAREA'||!['email','file','tel','text'].includes(el.type)||
      !label||label.length>80||el.readOnly||!el.name||el.value||!shown(el)&&el.type!=='file'||el.multiple||
      el.type==='file'&&el.accept&&!/pdf|application\/\*|\*\/\*/i.test(el.accept)){
      unknown=true
      if(required||el.checked)needs.add(questions.find(([pattern])=>pattern.test(name))?.[1]||'Additional questions')
    }
    if(/captcha|verif(y|ication) code/.test(name))verification=true
    if(/consent|agree|opt in|privacy|authorize|certify/.test(name))consent=true
    fields.push({label,type:el.type,required:!!required,name:el.name,accept:el.accept||''})
    elements.push(el)
  }
  if(verification||f.querySelector('iframe,[class*="captcha" i],[data-sitekey]')||/captcha|verify (?:that )?you are|security check/i.test(f.innerText))return {reason:'verification'}
  if(/assessment required|start (?:an |your )?(?:assessment|interview)/i.test(f.innerText))return {reason:'assessment'}
  if(consent||/\b(?:agree|acknowledge|accept the terms|certify|consent|i authorize)\b|by (?:clicking|applying|submitting)/i.test(text))return {reason:'consent',needs:[...needs]}
  const buttons=controls.filter(c=>shown(c)&&['submit','image','button'].includes(c.type))
  if(/\b(?:next|continue|step 1 of)\b/i.test(buttons.map(e=>e.innerText||e.value).join(' ')))return {reason:'steps',needs:[...needs]}
  if(needs.size||unknown)return {reason:'questions',needs:[...needs]}
  const submit=buttons[0]
  const action=new URL(f.action||location.href,location.href)
  if(!fields.length||fields.length>7||new Set(fields.map(x=>x.name)).size!==fields.length||
     !submit||buttons.length!==1||submit.type!=='submit'||submit.disabled||submit.form!==f||submit.hasAttribute('formaction')||
     submit.hasAttribute('formmethod')||submit.hasAttribute('formtarget')||submit.hasAttribute('formenctype')||submit.formNoValidate||
     f.noValidate||f.querySelector('[contenteditable=true]')||f.target&&f.target!=='_self'||f.method!=='post'||f.enctype!=='multipart/form-data'||
     action.href!==meta.url||!/^submit (?:your )?application$/i.test((submit.innerText||submit.value).trim()))return {reason:'unverified'}
  const shape={url:canonical,action:action.href,title:meta.title,fields,button:submit.innerText||submit.value}
  if(!approved)return {shape}
  if(JSON.stringify(shape)!==approved.shape)return {reason:'changed'}
  for(const [i,el] of elements.entries()){
    const v=approved.values[i]
    if(el.type==='file'){
      if(!v?.data)return {reason:'questions'}
      const dt=new DataTransfer()
      dt.items.add(new File([Uint8Array.from(atob(v.data),c=>c.charCodeAt(0))],v.name,{type:'application/pdf'}))
      el.files=dt.files
      if(el.files?.length!==1||el.files[0].size!==v.size)return {reason:'changed'}
    }else{
      if(typeof v!=='string'||!v)return {reason:'questions'}
      el.value=v
      if(el.value!==v)return {reason:'changed'}
    }
  }
  if(!f.checkValidity()||[...f.elements].some(e=>e.getAttribute('aria-invalid')==='true'))return {reason:'questions'}
  submit.click()
  return {clicked:true}
}

const digest=s=>createHash('sha256').update(JSON.stringify(s)).digest('hex')
export function readyReport(info){
  if(info.reason)return {reason:info.reason,needs:info.needs||[]}
  const shape=info.shape
  // Do not expose values, scripts, hidden controls, employer instructions or
  // custom questions to the client model. Only application labels are used.
  const fields=shape.fields.map(({label,type})=>({label:normalizeLabel(label),type}))
  if(fields.some(x=>x.label.length>50||/\d/.test(x.label)))return {reason:'unverified'}
  return {fields,at:Date.now(),digest:digest(shape)}
}
export async function handleForm(page,meta,docs,guard,network){
  const info=await page.evaluate(inspectPublicForm,meta)
  const report=readyReport(info)
  if(!docs||report.reason)return report
  const check=meta.assist
  if(!validCheck(check)||check.digest!==report.digest||!validateMap(report.fields,check.keys))return {reason:'changed'}
  const values=[]
  for(const key of check.keys){
    if(['resume','coverLetter'].includes(key)){
      if(!docs[key])return {reason:'questions'}
      const bytes=await makePdf(docs,key)
      values.push({name:filename(docs,key),size:bytes.length,data:Buffer.from(bytes).toString('base64')})
    }else values.push(key==='full'?docs.first+' '+docs.last:docs[key])
  }
  await guard()
  if(!validCheck(check))return {reason:'changed'}
  network.allowed=true
  const result=await page.evaluate(inspectPublicForm,meta,{shape:JSON.stringify(info.shape),values}).catch(()=>null)
  if(result?.reason)return result
  // The transport admits exactly one native POST. A timeout, an unrelated
  // page, or a success string without an accepted request is never a receipt.
  const letter=check.keys.includes('coverLetter')
  for(let i=0;i<20;i++){
    await new Promise(resolve=>setTimeout(resolve,450))
    if(network.accepted&&page.url()===meta.url&&await page.evaluate(()=>{
      if(document.querySelector('form input[type=file],form input[type=email]'))return false
      const el=document.querySelector('.confirmation,[role=status],main,h1,h2')
      return !!el?.getClientRects().length&&/thank you for (?:applying|your application)|(?:we (?:have )?received your application|application (?:was |has been )?(?:successfully )?(?:submitted|received))/i.test(el.innerText)
    }).catch(()=>false))return {reason:'confirmed',letter,responses:[],
      contact:report.fields.flatMap((field,i)=>typeof values[i]==='string'?[{question:field.label,answer:values[i]}]:[])}
  }
  return {reason:'uncertain',letter}
}
export async function restrictForm(page,url){
  const network={allowed:false,sent:false,accepted:false}
  let sentRequest
  await page.setBypassServiceWorker(true)
  // Only static HTML forms. Website scripts, tracking requests, cross-site
  // redirects, form overrides and third-party uploads are excluded.
  await page.setJavaScriptEnabled(false)
  await page.setRequestInterception(true)
  page.on('request',req=>{
    const link=new URL(req.url())
    const navigation=req.isNavigationRequest()&&req.frame()===page.mainFrame()
    const main=navigation&&link.href===url
    // Record only a flag. Never follow a new destination or infer login from its URL.
    if(navigation&&!main&&!network.allowed)network.redirected=true
    const style=req.method()==='GET'&&req.resourceType()==='stylesheet'&&link.origin===new URL(url).origin&&!link.username&&!link.password
    let allow=style||main&&req.method()==='GET'
    if(main&&req.method()==='POST'&&network.allowed&&!network.sent){
      network.sent=true
      sentRequest=req
      allow=true
    }
    void (allow?req.continue():req.abort()).catch(()=>{})
  })
  page.on('response',r=>{
    if(sentRequest&&r.request()===sentRequest&&r.status()>=200&&r.status()<300)network.accepted=true
  })
  return network
}
// The public posting is fetched before a browser is opened. Classify a stop
// at this stage too, without returning the response body or redirect target.
export async function readFormPosting(url,reqId){
  let status
  try{
    const record=await loadPosting(url,async (link,options)=>{
      status=undefined
      const response=await fetch(link,options)
      status=response.status
      return response
    })
    const expected=String(reqId??'').trim()
    if(expected&&expected!==String(record.reqId??'').trim())return {reason:'changed'}
    return {record}
  }catch(error){
    if(status===401)return {reason:'login'}
    if(status===404)return {reason:'missing'}
    if(status===410||error?.message==='expired')return {reason:'closed'}
    if([301,302,303,307,308].includes(status)||/^different (?:id|url|job)$/.test(error?.message))return {reason:'changed'}
    return {reason:'unavailable'}
  }
}

export async function visitForm(launch,target,job,docs=null,guard=null){
  let browser,network
  try{
    const {record,reason}=await readFormPosting(target.source,job.reqId)
    if(reason)return {reason}
    if(!fitsJob({...job,url:target.source},record))return {reason:'changed'}
    if(/by (?:clicking|applying|submitting).{0,100}(?:agree|accept|consent|authorize)|AI.generated calls/i.test(record.description))return {reason:'consent'}
    browser=await launch()
    const page=await browser.newPage()
    network=await restrictForm(page,target.url)
    const res=await page.goto(target.url,{waitUntil:'domcontentloaded',timeout:14000})
    if(network.redirected||page.url()!==target.url)return {reason:'changed'}
    if(res?.status()===401)return {reason:'login'}
    if(res?.status()===404)return {reason:'missing'}
    if(res?.status()===410)return {reason:'closed'}
    if(!res?.ok())return {reason:'unavailable'}
    return await handleForm(page,{url:target.url,title:job.title,assist:target.assist,inspection:!docs},docs,guard,network)
  }catch{return {reason:network?.allowed?'uncertain':network?.redirected?'changed':'unavailable'}}
  finally{await browser?.close().catch(()=>{})}
}
