// Only for the reviewed Greenhouse board. Use the employer's own form and
// retain its normal validation. Never synthesize a submission or retry a write.
import {boardMatches,menuLayout,reviewedQuestions} from './greenhouse-menus.mjs'
import {reviewedUpload,matchesApplication} from './greenhouse-packet.mjs'
import {screenPage,fillScreen,checkDropdowns,questionControls} from './employer-questions.mjs'
import {makePdf,filename} from './application-pdf.mjs'
import {currentProof} from './screening.mjs'
import {observeReceipt} from './delivery-budget.mjs'

const board='https://boards.greenhouse.io'
const storage='https://grnhse-prod-jben-us-east-1.s3.amazonaws.com'
const geocode='https://api-geocode-earth-proxy.greenhouse.io'
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const held={reason:'uncertain'}
const bail=()=>{throw Error('Check application')}
const clean=(res,statuses)=>statuses.includes(res.status())&&!res.fromCache()&&!res.fromServiceWorker()&&
  !res.headers().location&&!res.headers().refresh&&!res.request().redirectChain().length
async function json(res,limit=65536){
  if(!clean(res,[200,201])||!/^application\/json(?:;|$)/i.test(res.headers()['content-type'])||
     Number(res.headers()['content-length'])>limit)return null
  const bytes=await res.content()
  return bytes.length<=limit?JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)):null
}
export function isSetup(req){
  const u=new URL(req.url())
  return req.method()==='GET'&&u.origin===board&&u.pathname==='/uncacheable_attributes/presigned_fields'&&
    !u.username&&!u.password&&!u.hash&&u.searchParams.size===1&&u.searchParams.get('fields[]')==='resume'&&
    req.resourceType()==='fetch'&&!req.redirectChain().length
}
export async function setupFor(res){
  const data=await json(res)
  const {key,fields}=data?.resume||{}
  const allowed=['x-amz-server-side-encryption','success_action_status','policy','x-amz-credential','x-amz-algorithm','x-amz-date','x-amz-signature']
  if(![storage,storage+'/'].includes(data?.url)||typeof key!=='string'||key.length>1024||
     !key||key.startsWith('/')||/[?#\\\x00-\x1f]/.test(key)||new URL(storage+'/'+key).origin!==storage||
     key.split('/').some(x=>x==='.'||x==='..')||
     !fields||Object.keys(fields).length!==allowed.length||!allowed.every(k=>typeof fields[k]==='string'&&fields[k])||
     !['201','204'].includes(fields.success_action_status))return null
  // Compare the browser-generated form in memory. Never log or persist its fields.
  return {status:Number(fields.success_action_status),matches(form){
    const names=[...allowed,'key','file','utf8','Content-Type','authenticity_token']
    return [...form].length===names.length&&names.every(k=>form.getAll(k).length===1)&&
      allowed.every(k=>form.get(k)===fields[k])&&form.get('key')===key&&['application/octet-stream','application/pdf'].includes(form.get('Content-Type'))
  }}
}
export function selectedCity(data,reviewed){
  if(typeof reviewed!=='string'||!Array.isArray(data?.features))return null
  const norm=s=>s.toLowerCase().replace(/\s+/g,' ').trim().replace(/,\s*(?:united states(?: of america)?|us|usa)$/,'').replace(/,\s*florida$/,', fl')
  const matches=data.features.filter(f=>typeof f?.properties?.label==='string'&&norm(f.properties.label)===norm(reviewed))
  if(matches.length!==1)return null
  const {geometry,properties}=matches[0]
  const [longitude,latitude]=geometry?.coordinates||[]
  if(geometry?.type!=='Point'||properties.country_a!=='USA'||properties.layer!=='locality'||
     !Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)return null
  return {reviewed,label:properties.label,latitude,longitude}
}
// A status code or navigation is insufficient. Require an explicit affirmative
// on the exact POST and separately verify the visible confirmation for this job.
const affirmative=/^(?:your application (?:was |has been )?(?:successfully )?(?:received|submitted)|we(?: have|['’]ve) received your application|application (?:received|submitted))[.!]?$/i
export function accepted(body,id){
  if(!body||typeof body!=='object'||Array.isArray(body)||typeof body.message!=='string'||
    !affirmative.test(body.message.trim())||Object.keys(body).some(k=>!['message','success','job_id','application_id'].includes(k)))return false
  if('job_id' in body&&String(body.job_id)!==id||'success' in body&&body.success!==true)return false
  if('application_id' in body&&!/^[1-9]\d*$/.test(String(body.application_id)))return false
  return body.success===true||('job_id' in body&&'application_id' in body)
}
function confirmation(){
  if(document.querySelector('form,input,textarea,[role=alert],[aria-invalid=true]'))return false
  const el=document.querySelector('main')||document.body
  if(!el?.checkVisibility({opacityProperty:true,visibilityProperty:true}))return false
  const text=el.innerText.replace(/\s+/g,' ').trim()
  return /^(?:thank you for (?:applying|your application)[.!]? ?)?(?:your application (?:was |has been )?(?:successfully )?(?:received|submitted)|we(?: have|['’]ve) received your application|application (?:received|submitted))[.!]?$/i.test(text)
}
// The approved version may keep a letter even when the reviewed form
// accepts only a résumé. Limit the copy passed to the browser.
export function twoStepDocuments(target,docs){
  if(target?.provider!=='greenhouse'||target.screen?.letter!==false||!docs?.resume)return null
  return {...docs,coverLetter:''}
}
export function twoStepShape(){
  const form=document.querySelector('form#application-form')
  return !!form&&form.method==='get'&&form.action===location.href&&!form.target&&
    !form.querySelector('input[type=hidden],input[type=checkbox],input[type=radio],button[formaction]')&&
    form.querySelectorAll('[role=combobox]').length===4&&form.querySelectorAll('input[type=file]').length===1&&
    form.querySelectorAll('button[type=submit]').length===1
}
export async function attachTwoStep(page,target,guard){
  const url=target.url,post=url.replace('https://job-boards.greenhouse.io',board)
  const done=url+'/confirmation',place=target.screen?.answers?.[1]
  if(!boardMatches(url)||target.provider!=='greenhouse'||target.screen?.digest!==reviewedQuestions||
     !currentProof(target.screen)||target.screen.letter!==false||typeof guard?.final!=='function'||
     typeof guard.beforeApplication!=='function'||typeof guard.budget?.canSend!=='function')bail()
  const g={url,locked:false,bad:false}
  const active=()=>!g.bad&&g.active?.()&&page.url()===url&&currentProof(target.screen)&&guard.budget.canSend()===true
  g.allowed=active
  await page.setBypassServiceWorker(true)
  // Capture the POST response before Greenhouse navigates. The browser may
  // discard the body by the time the confirmation document starts loading.
  const watcher=await page.createCDPSession()
  watcher.on('Fetch.requestPaused',async event=>{
    const {requestId,request,responseStatusCode,responseHeaders}=event
    try{
      if(request.method==='POST'){
        if(request.url!==post||!g.postSent||g.proofSeen||!g.active?.())bail()
        g.proofSeen=true
        const headers=Object.fromEntries(responseHeaders.map(({name,value})=>[name.toLowerCase(),value]))
        if([200,201].includes(responseStatusCode)&&!headers.location&&!headers.refresh&&
           /^application\/json(?:;|$)/i.test(headers['content-type'])&&!(Number(headers['content-length'])>16384)){
          const {body,base64Encoded}=await watcher.send('Fetch.getResponseBody',{requestId})
          const bytes=Buffer.from(body,base64Encoded?'base64':'utf8')
          g.accepted=bytes.length<=16384&&accepted(JSON.parse(bytes.toString('utf8')),url.split('/').pop())
        }else g.accepted=false
      }
    }catch{g.bad=true}
    finally{await watcher.send('Fetch.continueResponse',{requestId}).catch(()=>{g.bad=true})}
  })
  await watcher.send('Fetch.enable',{patterns:[{urlPattern:post,requestStage:'Response'}]})
  await page.setRequestInterception(true)
  page.on('request',async req=>{
    try{
      const u=new URL(req.url()),main=req.frame()===page.mainFrame(),nav=req.isNavigationRequest()
      const direct=main&&!req.redirectChain().length&&!u.username&&!u.password&&!u.hash
      const fetching=direct&&!nav&&['fetch','xhr'].includes(req.resourceType())
      if(req.method()==='GET'){
        if(!g.locked&&direct){
          if(nav&&u.href===url&&!g.opened){g.opened=true;return await req.continue()}
          if(!nav&&u.origin==='https://job-boards.cdn.greenhouse.io'&&!u.search&&/\.(?:m?js|css|json|woff2?|webp)$/i.test(u.pathname))return await req.continue()
          if(!g.setup&&isSetup(req)){g.setup=req;return await req.continue()}
          if(!nav&&['www.recaptcha.net','www.gstatic.com','www.google.com'].includes(u.hostname)&&u.protocol==='https:'&&req.resourceType()==='script')return await req.continue()
        }
        if(fetching&&active()&&!g.lookup&&u.origin===geocode&&u.pathname==='/v1/autocomplete'&&
           u.searchParams.get('text')===place&&u.searchParams.getAll('text').length===1&&
           [...u.searchParams.keys()].every(k=>['api_key','text','lang','layers'].includes(k))){
          g.lookup=req;return await req.continue()
        }
        if(direct&&nav&&g.postSent&&!g.document&&u.href===done&&g.active?.()&&!g.bad){
          g.document=req
          // Keep the original response available until its body has been checked.
          if(!await until(g,()=>g.accepted!==undefined,3000)||!g.accepted||!g.active())return await req.abort()
          return await req.continue()
        }
        if(main&&nav)g.bad=true
        return await req.abort()
      }
      if(req.method()==='OPTIONS'&&![storage+'/',post].includes(u.href))return await req.abort()
      if(!active()||nav||req.redirectChain().length||![storage+'/',post].includes(u.href))bail()
      if(req.method()==='OPTIONS'&&req.headers().origin===new URL(url).origin&&req.headers()['access-control-request-method']==='POST'&&
         (u.href===post?g.clicked&&!g.post:g.ready&&!g.file))return await req.continue()
      if(req.method()!=='POST'||!fetching||!req.hasPostData())bail()
      const type=req.headers()['content-type']||''
      if(u.href===storage+'/'){
        if(!g.ready||g.file||!/^multipart\/form-data;\s*boundary=/i.test(type))bail()
        g.file=req
        const body=await req.content()
        if(!body||body.length>g.bytes.length+65536)bail()
        const form=await new Response(body,{headers:{'Content-Type':type}}).formData()
        if(!g.config.matches(form))bail()
        g.attachment=await reviewedUpload(req.url(),form,g.name,g.bytes)
        if(!g.attachment||!active())bail()
        g.fileSent=true
      }else{
        if(!g.clicked||!g.uploaded||g.post||!/^application\/json(?:;|$)/i.test(type))bail()
        g.post=req
        const body=await req.content()
        if(!body||body.length>100000)bail()
        const raw=new TextDecoder('utf-8',{fatal:true}).decode(body),payload=JSON.parse(raw)
        if(JSON.stringify(payload)!==raw||Object.keys(payload).some(k=>!['job_application','g-recaptcha-enterprise-token','fingerprint'].includes(k))||
           payload.job_application?.from_job_board_renderer!==true||payload.job_application.mapped_url_token!==null||
           payload.job_application.appcast_click_id!==null||!matchesApplication({...g.expected,attachment:g.attachment},u.href,payload))bail()
        if(!active()||await guard.beforeApplication()===false||!active())bail()
        g.postSent=true
      }
      return await req.continue()
    }catch{
      g.bad=true
      await req.abort().catch(()=>{})
    }
  })
  page.on('response',async res=>{
    try{
      const req=res.request()
      if(req===g.setup)g.config=await setupFor(res)
      if(req===g.lookup)g.city=selectedCity(await json(res,262144),place)
      if(req===g.file&&g.fileSent)g.uploaded=clean(res,[g.config.status])
      if(req===g.post&&g.postSent)g.responseOK=clean(res,[200,201])
      if(req===g.document)g.confirmed=clean(res,[200])&&/^text\/html(?:;|$)/i.test(res.headers()['content-type'])
    }catch{g.bad=true}
  })
  return g
}
async function until(g,check,ms){
  const end=Date.now()+ms
  while(!g.bad&&Date.now()<end){
    if(check())return true
    await wait(75)
  }
  return false
}
export async function driveTwoStep(page,g,meta,docs,guard,inspectForm){
  const {screen,...view}=meta
  view.screened=true
  if(g.locked||g.bad||page.url()!==g.url||meta.url!==g.url||meta.withLetter||!currentProof(screen)||
     !await page.evaluate(twoStepShape)||!await until(g,()=>g.config,2200))return {reason:'unverified'}
  const check=await page.evaluate(inspectForm,view)
  if(check.reason||check.letter)return {reason:check.reason||'changed'}
  const report=await screenPage(page,view)
  if(!menuLayout(view,{...report,literalMultipart:false,letter:false})||report.digest!==screen.digest)return {reason:'changed'}
  const {first,last,email,phone}=docs,contact={first,last,email,phone}
  if(!first||!last||!email||!/^\d{10}$/.test(phone)||screen.answers[0]!=='United States +1'||
     !['Yes','No'].includes(screen.answers[5]))return {reason:'questions'}
  g.bytes=Buffer.from(await makePdf(docs,'resume'))
  g.name=filename(docs,'resume')
  const values={...contact,resume:{name:g.name,size:g.bytes.length,data:g.bytes.toString('base64')}}
  g.locked=true
  try{
    await guard()
    if(g.bad||page.url()!==g.url||await guard.final()===false)return held
    return await observeReceipt(guard.budget,async active=>{
      g.active=active
      if(!g.allowed())return held
      const {answers}=await fillScreen(page,meta,async()=>{if(!g.allowed())bail()})
      if(!answers||!g.allowed()||!await until(g,()=>g.city,1100)||
         !await checkDropdowns(page,answers)||!(await page.evaluate(questionControls,meta.provider,'verify',answers))?.ok)return held
      g.expected={contact,city:g.city,destination:g.url,screen}
      g.ready=true
      const filled=await page.evaluate(inspectForm,view,values)
      if(filled.reason||filled.letter||!await until(g,()=>g.uploaded,5000)||!g.allowed())return held
      if(!await checkDropdowns(page,answers)||!(await page.evaluate(questionControls,meta.provider,'verify',answers))?.ok)return held
      await wait(350)
      const ready=await page.evaluate(inspectForm,{...view,uploadedName:g.name})
      if(ready.reason||ready.letter||!await page.evaluate(()=>{
        const f=document.getElementById('application-form'),button=f?.querySelector('button[type=submit]')
        return f?.checkValidity()&&!f.querySelector('[aria-invalid=true]')&&button&&!button.disabled&&button.getAttribute('aria-disabled')!=='true'
      })||!g.allowed())return held
      g.clicked=true
      await page.click('#application-form button[type=submit]')
      if(!await until(g,()=>g.accepted!==undefined,5500)||!g.accepted||
         !await until(g,()=>g.confirmed&&page.url()===g.url+'/confirmation',4000))return held
      for(let i=0;i<2;i++){
        await wait(250)
        if(!active()||g.bad||!g.responseOK||page.url()!==g.url+'/confirmation'||!await page.evaluate(confirmation))return held
      }
      return {reason:'confirmed',receiptVerified:true,letter:false,contact:['First name','Last name','Email','Phone'].map((question,i)=>
        ({question,answer:[first,last,email,phone][i]})),responses:answers.fields.map((field,i)=>({question:field.label,answer:answers.answers[i]}))}
    })
  }catch{return held}
  finally{g.active=null;g.expected=null;g.config=null;g.bytes=null}
}
