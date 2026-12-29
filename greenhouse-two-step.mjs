import {attendedResources,verificationResource,applicantResource} from './verification-browser.mjs'
import {installDeliverySender} from './sender-session.mjs'
import {senderCallbacks} from './sender-callbacks.mjs'
import {isDeepStrictEqual} from 'node:util'
import {automaticForm} from './automatic-form.mjs'
import {visibleStep} from './visible-step.mjs'
import {viewStep} from './completion-frame.mjs'
// Only for the reviewed Greenhouse forms. Use the employer's own form and
// retain its normal validation. Never synthesize a submission or retry a write.
import {pairFor} from './greenhouse-pair.mjs'
import {boardMatches,menuLayout,reviewedQuestions} from './greenhouse-menus.mjs'
import {reviewedUpload,matchesApplication,rendererLayout} from './greenhouse-packet.mjs'
import {screenPage,fillScreen,checkDropdowns,questionControls,cityReadback} from './employer-questions.mjs'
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
// For S3 POST 201, Location identifies the created object. It is never
// followed. Require the receipt for this exact multipart key even when
// the browser exposes no Location header. Do not relax clean() elsewhere.
const bucket=new URL(storage).hostname.split('.')[0]
const receiptLimit=16384
function storageReceipt(text){
  // Accept just the four scalar fields of PostResponse, in any order.
  // No nested markup, DTDs, arbitrary entities or repeated fields.
  const root=/^(?:<\?xml version="1\.0"(?: encoding="UTF-8")?\?>\s*)?<PostResponse(?: xmlns="http:\/\/s3\.amazonaws\.com\/doc\/2006-03-01\/")?>([\s\S]+)<\/PostResponse>$/.exec(text.trim())
  if(!root)return null
  let rest=root[1].trim()
  const result={}
  for(let i=0;i<4;i++){
    const field=/^<(Location|Bucket|Key|ETag)>([^<>]+)<\/\1>/.exec(rest)
    if(!field||Object.hasOwn(result,field[1]))return null
    result[field[1]]=field[2]
    rest=rest.slice(field[0].length).trimStart()
  }
  if(rest)return null
  const tag=/^(?:"([a-fA-F0-9]{32})"|&quot;([a-fA-F0-9]{32})&quot;)$/.exec(result.ETag)
  if(!tag)return null
  result.ETag='"'+(tag[1]||tag[2])+'"'
  return result
}
export async function uploadResponseIssue(res,file){
  try{
    const req=res.request(),headers=res.headers(),status=res.status()
    if(req!==file.req||req.method()!=='POST'||req.url()!==storage+'/'||res.url()!==req.url())
      return 'attachment_origin'
    if(req.redirectChain().length||status>=300&&status<400||'refresh' in headers)
      return 'attachment_redirect'
    if(res.fromCache()||res.fromServiceWorker())return 'attachment_replay'
    if(status!==file.config.status||![201,204].includes(status))return 'attachment_status'
    if(status===204)return 'location' in headers?'attachment_location':null
    if(!/^application\/xml(?:;\s*charset=utf-8)?$/i.test(headers['content-type'])||
      'content-length' in headers&&(!/^\d+$/.test(headers['content-length'])||
        Number(headers['content-length'])>receiptLimit))return 'attachment_headers'
    const bytes=await res.content()
    if(!bytes?.length||bytes.length>receiptLimit)return 'attachment_xml'
    const receipt=storageReceipt(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
    if(!receipt)return 'attachment_xml'
    const {Key:key,Location,Bucket,ETag}=receipt
    if(Bucket!==bucket||key.length>1024||!/^[a-zA-Z0-9._/-]+$/.test(key)||
      key.split('/').some(s=>!s||s==='.'||s==='..')||
      !file.attachment.matches(storage+'/'+key,file.name))return 'attachment_reference'
    const locationMatches=value=>value===storage+'/'+key||value===storage+'/'+encodeURIComponent(key)
    if(!locationMatches(Location)||'location' in headers&&!locationMatches(headers.location))
      return 'attachment_location'
    if('etag' in headers&&headers.etag!==ETag)return 'attachment_headers'
    return null
  }catch{return 'attachment_unreadable'}
}
async function json(res,limit=65536){
  if(!clean(res,[200,201])||!/^application\/json(?:;|$)/i.test(res.headers()['content-type'])||
     Number(res.headers()['content-length'])>limit)return null
  const bytes=await res.content()
  return bytes.length<=limit?JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)):null
}
export function isSetup(req,pair=false){
  const u=new URL(req.url()),fields=u.searchParams.getAll('fields[]')
  return req.method()==='GET'&&u.origin===board&&u.pathname==='/uncacheable_attributes/presigned_fields'&&
    !u.username&&!u.password&&!u.hash&&u.searchParams.size===(pair?2:1)&&
    fields.length===u.searchParams.size&&fields[0]==='resume'&&(!pair||fields[1]==='cover_letter')&&
    req.resourceType()==='fetch'&&!req.redirectChain().length
}
export async function setupFor(res,pair=false,mark=()=>{}){
  const data=await json(res)
  const resume=setupFile(data?.url,data?.resume,!pair)
  if(!pair){
    if(!resume){
      const code=res.status()
      mark(code===403?'forbidden':code===429?'limited':code!==200&&code!==201?'status':
        res.fromCache()?'cache':res.fromServiceWorker()?'worker':!data?'response':
        ![storage,storage+'/'].includes(data.url)?'origin':!data.resume?'slot':
        !data.resume.fields||Object.keys(data.resume.fields).length!==7?'fields':'configuration')
    }
    return resume
  }
  const letter=setupFile(data?.url,data?.cover_letter)
  if(!resume||!letter||data.resume.key===data.cover_letter.key||
    [data.resume.key,data.cover_letter.key].some(key=>/[\s%]/.test(key))||
    Object.keys(data).some(k=>!['url','resume','cover_letter'].includes(k)))return null
  return {resume,coverLetter:letter}
}
// The single-file uploader expands both tokens when creating FormData.
// Treat every other character as literal. The resolved key is later bound
// to the reviewed PDF and must appear verbatim in the application.
function uploadKey(key,single){
  if(!/[{}]/.test(key))return value=>value===key
  const parts=key.split(/(\{timestamp\}|\{unique_id\})/)
  if(!single||parts.length!==5||parts[1]===parts[3]||
    [parts[0],parts[2],parts[4]].some(part=>/[{}%$\s]/.test(part)))return null
  const start=Date.now()
  return value=>{
    if(typeof value!=='string'||value.length>1024)return false
    const idLength=value.length-parts[0].length-parts[2].length-parts[4].length-13
    if(idLength<1||idLength>14)return false
    const stampFirst=parts[1]==='{timestamp}'
    const timestampAt=parts[0].length+(stampFirst?0:idLength+parts[2].length)
    const idAt=parts[0].length+(stampFirst?13+parts[2].length:0)
    const stamp=value.slice(timestampAt,timestampAt+13)
    const id=value.slice(idAt,idAt+idLength)
    return /^\d{13}$/.test(stamp)&&Number(stamp)>=start&&Number(stamp)<=Date.now()&&
      /^[a-z0-9]+$/.test(id)&&value===key.replace('{timestamp}',stamp).replace('{unique_id}',id)
  }
}
function setupFile(url,slot,single=false){
  const {key,fields}=slot||{}
  const allowed=['x-amz-server-side-encryption','success_action_status','policy','x-amz-credential','x-amz-algorithm','x-amz-date','x-amz-signature']
  if(![storage,storage+'/'].includes(url)||typeof key!=='string'||key.length>1024||
     !key||key.startsWith('/')||/[?#\\\x00-\x1f]/.test(key)||new URL(storage+'/'+key).origin!==storage||
     key.split('/').some(x=>x==='.'||x==='..')||
     !fields||Object.keys(fields).length!==allowed.length||!allowed.every(k=>typeof fields[k]==='string'&&fields[k])||
     !['201','204'].includes(fields.success_action_status))return null
  const keyMatches=uploadKey(key,single)
  if(!keyMatches)return null
  // Compare the browser-generated form in memory. Never log or persist its fields.
  function mismatch(form){
    const names=[...allowed,'key','file','utf8','Content-Type','authenticity_token']
    if([...form].length!==names.length||!names.every(k=>form.getAll(k).length===1))return 'attachment_parts'
    if(!allowed.every(k=>form.get(k)===fields[k]))return 'attachment_setup'
    if(!keyMatches(form.get('key')))return 'attachment_key'
    if(!['application/octet-stream','application/pdf'].includes(form.get('Content-Type'))||
      typeof form.get('file')==='string')return 'attachment_type'
    return null
  }
  return {status:Number(fields.success_action_status),mismatch,matches:form=>!mismatch(form)}
}
// The menu filters by the typed query. Keep the reviewed answer untouched.
// Only the reviewed single-file layout uses this Florida city/state search.
export function citySearch(reviewed){
  if(typeof reviewed!=='string')return null
  const parts=/^([^,\r\n]+),[ ]*(?:FL|Florida)(?:,[ ]*(?:US|USA|United States(?: of America)?))?$/i.exec(reviewed.trim())
  return parts?.[1].trim()?parts[1].trim()+', FL':null
}
export function selectedCity(data,reviewed,strict=false){
  if(typeof reviewed!=='string'||!Array.isArray(data?.features))return null
  const norm=s=>s.toLowerCase().replace(/\s+/g,' ').trim().replace(/,\s*(?:united states(?: of america)?|us|usa)$/,'').replace(/,\s*florida$/,', fl')
  const matches=data.features.filter(f=>typeof f?.properties?.label==='string'&&norm(f.properties.label)===norm(reviewed))
  if(matches.length!==1)return null
  const {geometry,properties}=matches[0]
  if(!Array.isArray(geometry?.coordinates))return null
  const [longitude,latitude]=geometry.coordinates
  if(geometry?.type!=='Point'||properties.country_a!=='USA'||properties.layer!=='locality'||
     !Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)return null
  if(strict){
    const {name,locality,region,region_a,country}=properties
    if(!citySearch(reviewed)||typeof name!=='string'||!name.trim()||name!==locality||
       region_a!=='FL'||region!=='Florida'||country!=='United States'||
       norm(name+', FL')!==norm(reviewed)||geometry.coordinates.length!==2)return null
    // Greenhouse expands the selected feature's state and country in both
    // the rendered choice and the outbound JSON. Verify both independently.
    return {reviewed,label:[name,region,country].join(', '),latitude,longitude}
  }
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
  if(target?.provider!=='greenhouse'||!docs?.resume)return null
  if(target.screen?.letter===true){
    const pair=pairFor(target.url)
    if(!pair||pair.digest!==target.screen.digest||!docs.coverLetter?.trim())return null
    return {...docs}
  }
  if(target.screen?.letter!==false)return null
  return {...docs,coverLetter:''}
}
// Single-file Greenhouse can mount the phone search well after the form.
// Both inspections and the sender require the real control on the same page.
export const phoneReadyMs=15000
export function twoStepShape(pair=null,probe=false,uploading=false,authorizationKey){
  const form=document.querySelector('form#application-form')
  const exact=!!form&&form.method==='get'&&form.action===location.href&&!form.target&&
    !form.querySelector('input[type=hidden],input[type=radio],button[formaction],input:checked')&&
    form.querySelectorAll('input[type=checkbox]').length===(pair?.ranges??0)&&
    (uploading?!pair&&!form.querySelector('input[type=file]')&&
      form.querySelectorAll('.file-upload .file-upload__progressbar').length===1:
      form.querySelectorAll('input[type=file]').length===(pair?2:1)&&
      !!form.querySelector('input#resume[type=file]:enabled'))&&
    (!pair||!!form.querySelector('input#cover_letter[type=file]:enabled'))&&
    form.querySelectorAll('button[type=submit]').length===1
  if(!exact)return false
  const boxes=[...form.querySelectorAll('[role=combobox]')]
  if(pair)return boxes.length===pair.combos
  // The blank single-file form renders three controls first. Only the
  // phone widget's own search control may still be mounting.
  const [country,city,authorization]=[boxes[0],boxes.at(-2),boxes.at(-1)]
  if(boxes.length<3||country.id!=='country'||city.id!=='candidate-location'||
     authorization.id!==(authorizationKey??'question_9206145005')||!form.querySelector('input#phone:enabled'))return false
  if(boxes.length===3)return probe?'phone_pending':false
  return boxes.length===4&&boxes[1].type==='search'&&/^iti-\d+__search-input$/.test(boxes[1].id)
}
// Observe the exact control on the original form. A delegated handler can
// consume the click before it reaches the button or a native submit event.
function observeButton(original,contact){
  const form=document.querySelector('form#application-form')
  const button=form?.querySelector('button[type=submit]')
  let armed=false,clicks=0,wrong=false,invalid=false
  const current=()=>!!button&&form.isConnected&&button.isConnected&&button.form===form&&
    (!original||original[0]===document&&original[1]===form)&&
    document.querySelectorAll('#application-form').length===1&&
    form.querySelectorAll('button[type=submit]').length===1&&form.querySelector('button[type=submit]')===button
  const listen=event=>{
    if(!event.isTrusted)return
    if(!armed||!current()||!event.composedPath().includes(button))wrong=true
    else clicks++
  }
  const reject=()=>{invalid=true}
  if(current()){
    window.addEventListener('click',listen,{capture:true,passive:true})
    form.addEventListener('invalid',reject,{capture:true,passive:true})
    button.scrollIntoView({behavior:'instant',block:'center',inline:'nearest'})
  }
  return (action,point)=>{
    if(action==='dispose'){
      window.removeEventListener('click',listen,true)
      form?.removeEventListener('invalid',reject,true)
      return
    }
    if(wrong)return 'off_target'
    if(clicks>1)return 'multiple'
    if(action==='sample'||action==='arm'){
      if(!current()||armed||clicks)return 'changed'
      if(button.matches(':disabled')||button.closest('[aria-disabled=true],[inert],[hidden]'))return 'disabled'
      if(!button.checkVisibility({visibilityProperty:true,opacityProperty:true}))return 'blocked'
      const rect=button.getBoundingClientRect()
      const x=Math.floor(rect.left+rect.width/2),y=Math.floor(rect.top+rect.height/2)
      if(x<0||y<0||x>=innerWidth||y>=innerHeight||rect.width<4||rect.height<4)return 'blocked'
      const hit=document.elementFromPoint(x,y)
      if(!hit||!button.contains(hit)||hit.closest('a,input,select,textarea,iframe,[contenteditable=true]'))return 'blocked'
      if(action==='sample')return {x,y,scrollX,scrollY}
      // The upload removes the file input, but the four contact fields
      // must still contain the reviewed values at the final hit test.
      if(contact){
        for(const [id,value] of [['first_name',contact.first],['last_name',contact.last],
                                  ['email',contact.email],['phone',contact.phone]]){
          const inputs=form.querySelectorAll('input#'+id)
          const input=inputs[0]
          if(inputs.length!==1||input.form!==form||input.disabled||!input.validity.valid)return 'changed'
          if(id==='phone'){
            const digits=input.value.replace(/\D/g,'')
            if(!/^[+(). 0-9-]+$/.test(input.value)||(digits!==value&&digits!=='1'+value))return 'changed'
          }else if(input.value!==value)return 'changed'
        }
      }
      if(scrollX!==point.scrollX||scrollY!==point.scrollY)return 'scrolling'
      if(x!==point.x||y!==point.y)return 'moving'
      if(!button.matches(':hover'))return 'hover'
      armed=true
      return 'armed'
    }
    if(clicks!==1)return current()?'click':'changed'
    if(invalid||form.querySelector('[aria-invalid=true],:invalid:not(fieldset):not(input[type=checkbox])'))return 'invalid'
    if(!form.isConnected)return 'changed'
    return 'observed'
  }
}
// An applicant can respond only inside the original browser. A waiter
// cannot assert success. Re-read the same document after the visible step.
export async function applicantStep(page,g){
  const initial=await page.evaluate(visibleStep)
  if(initial!=='human'||!g.attended)return initial
  if(g.prompt)return g.prompt
  const waitForStep=async()=>{
    const {current,waitForApplicant}=g.attended
    if(!current()||page.url()!==g.url||g.bad||!g.original)return 'human'
    const same=()=>g.original.evaluate(([d,f])=>document===d&&f?.isConnected===true&&
      f===document.querySelector('form#application-form')&&d.querySelectorAll('form#application-form').length===1)
    if(!await same()||!current())return 'human'
    const deadline=Math.min(performance.now()+20000,g.requestDeadline??Infinity)
    const ms=Math.floor(deadline-performance.now())
    if(ms<=0)return 'human'
    let timer
    try{
      const expired=new Promise(resolve=>{timer=setTimeout(resolve,ms,false)})
      if(await Promise.race([expired,waitForApplicant(ms)])!==true||
         !current()||g.bad||page.url()!==g.url||!await same()||performance.now()>=deadline)return 'human'
    }finally{clearTimeout(timer)}
    const next=await page.evaluate(visibleStep)
    return current()&&!g.bad&&performance.now()<deadline&&page.url()===g.url?next:'human'
  }
  g.prompt=waitForStep()
  try{return await g.prompt}finally{g.prompt=null}
}
function clickProblem(state){
  switch(state){
    case 'invalid':return 'application_invalid'
    case 'changed':return 'application_form_changed'
    case 'disabled':return 'application_button_disabled'
    case 'moving':return 'application_button_moving'
    case 'scrolling':return 'application_button_scrolling'
    case 'hover':return 'application_hover_lost'
    case 'timeout':return 'application_target_timeout'
    case 'blocked':return 'application_button_blocked'
    case 'multiple':return 'application_click_multiple'
    case 'off_target':return 'application_click_off_target'
    default:return 'application_click_missed'
  }
}
function stepProblem(step){
  return step==='validation'?'application_invalid':
    step==='email'?'application_email':step==='login'?'application_login':'application_verification'
}
// Reacquire only before arming. Scrolling can outlast a stationary sample,
// and the full form readback itself takes several browser round trips.
// Every new target observation must pass the entire review again.
async function prepareClick(page,g,review){
  const until=Math.min(g.requestDeadline,performance.now()+1800)
  const live=()=>!g.bad&&g.allowed()&&performance.now()<until
  let last,hover,issue='timeout',reviews=0
  const drift=(a,b)=>a.scrollX!==b.scrollX||a.scrollY!==b.scrollY?'scrolling':
    a.x!==b.x||a.y!==b.y?'moving':null
  while(live()){
    const step=await page.evaluate(visibleStep)
    if(step!=='monitoring')return stepProblem(step)
    const point=await g.button.evaluate(read=>read('sample'))
    if(typeof point==='string'){
      if(point!=='blocked'&&point!=='disabled')return clickProblem(point)
      issue=point
      last=hover=undefined
    }else if(!Number.isFinite(point?.x)||!Number.isFinite(point?.y))return 'application_button_blocked'
    else{
      const change=last&&drift(last,point)
      if(!last||change){
        if(change)issue=change
        last=point
      }else if(!hover||drift(hover,point)){
        if(!live())break
        await page.mouse.move(point.x,point.y)
        hover=point
        last=undefined
      }else{
        if(!live())break
        issue='timeout'
        reviews++
        if(await review()!==true)return 'application_form_changed'
        const ready=await page.evaluate(visibleStep)
        if(ready!=='monitoring')return stepProblem(ready)
        if(!live())break
        const status=await g.button.evaluate((read,p)=>read('arm',p),point)
        if(status==='armed')return performance.now()<until?null:'application_target_timeout'
        if(!['scrolling','moving','hover'].includes(status)||reviews>=3)return clickProblem(status)
        // No pointer press has occurred. Discard both samples and the old
        // hover even if the target returns to exactly its former position.
        issue=status
        last=hover=undefined
      }
    }
    await wait(35)
  }
  return g.allowed()?clickProblem(issue):'application_expired'
}
async function clickObserved(page,g){
  const visible=await applicantStep(page,g)
  if(visible!=='monitoring'){
    g.clickIssue=stepProblem(visible)
    return false
  }
  const state=await g.button.evaluate(read=>read())
  if(state==='observed')return true
  g.clickIssue=clickProblem(state)
  return false
}
// The first request and the response are separate waits. Neither extends
// the request budget, the journal authorization or the reviewed proof.
const requestWaitMs=12000
export async function clickOnce(page,g,review=async()=>true){
  if(g.clickStarted||g.clicked||g.button||!g.allowed())return false
  g.clickStarted=true
  try{
    g.requestDeadline=performance.now()+requestWaitMs
    const release=g.attended?await g.attended.acquirePointer():null
    try{
      if(g.bad||!g.allowed()||performance.now()>=g.requestDeadline||
         g.attended&&(typeof release!=='function'||!g.expected?.contact)){
        g.clickIssue='application_expired'
        g.bad=true
        return false
      }
      g.button=await page.evaluateHandle(observeButton,g.original,g.expected?.contact)
      const issue=await prepareClick(page,g,review)
      if(issue||g.bad||!g.allowed()||performance.now()>=g.requestDeadline){
        g.clickIssue=issue||'application_expired'
        g.bad=true
        return false
      }
      // Use the already verified pointer position. A second selector lookup
      // or automatic scroll here could direct the click at a different node.
      g.clicked=true
      await page.mouse.down()
      await page.mouse.up()
    }finally{release?.()}
    // Seeing the request only means it was intercepted. Keep the viewer
    // and form alive until the one authorization finishes. The request
    // handler independently enforces the same deadline before forwarding.
    while(!g.bad&&!g.postSent){
      if(g.post){
        if(performance.now()>=g.requestDeadline){
          g.clickIssue='application_authorization_timeout'
          break
        }
        await wait(25)
        continue
      }
      if(!g.allowed()||performance.now()>=g.requestDeadline){
        g.clickIssue=!g.allowed()?'application_expired':
          g.preflight?'application_preflight_timeout':'application_request_timeout'
        break
      }
      if(!await clickObserved(page,g))break
      await wait(100)
    }
    if(!g.bad&&g.post&&g.postSent&&!g.clickIssue)return true
  }catch{g.clickIssue='application_click_failed'}
  g.bad=true
  return false
}
// The reviewed single-file client awaits this employer check before
// requesting delivery. Our isolated browser cannot host the full exchange.
// Match the active loader, not footer text, a badge or an unrelated script.
// Do not collect query values, inspect challenge contents or widen networking.
export function needsEmployerCheck(req){
  if(req.method()!=='GET'||req.resourceType()!=='script')return false
  const u=new URL(req.url())
  return ['https://www.recaptcha.net','https://www.google.com'].includes(u.origin)&&
    u.pathname==='/recaptcha/enterprise.js'&&u.searchParams.has('render')
}
// A viewer ticket, public URL or serialized gate cannot supply the interception
// installed before navigation. Consume the process-local reference before awaiting.
const attached=new WeakMap(),continuations=new WeakMap()
export function takeViewerGate(g,page,target,guard,current,original){
  const record=attached.get(g)
  if(!record)return false
  attached.delete(g)
  if(!record.witnessed()||!record.navigated||record.page!==page||record.guard!==guard||!isDeepStrictEqual(record.target,target)||
    !isDeepStrictEqual(record.target,record.source)||g.bad||g.locked||g.pair||g.url!==target.url||
    !currentProof(target.screen)||typeof current!=='function'||typeof original?.evaluate!=='function'||
    typeof guard.beforeFill!=='function'||typeof guard.beforeUpload!=='function'||
    typeof guard.beforeApplication!=='function'||typeof guard.preparing!=='function')return false
  record.connected=()=>{
    if(record.lost)return false
    try{if(current()===true&&!page.isClosed())return true}catch{}
    record.lost=true
    return false
  }
  if(!record.bound.connected())return false
  g.original=original
  continuations.set(g,record.bound.guard)
  return true
}
export async function attachTwoStep(page,target,guard,attended,reviewedFields){
  const url=target.url,post=url.replace('https://job-boards.greenhouse.io',board)
  const done=url+'/confirmation',place=target.screen?.answers?.[1]
  const pair=pairFor(url)
  const layout=reviewedFields&&rendererLayout(target,reviewedFields)
  if(reviewedFields&&(!attended||pair||!layout))bail()
  if((!pair&&!layout&&!boardMatches(url))||target.provider!=='greenhouse'||target.screen?.digest!==(pair?.digest??layout?.digest??reviewedQuestions)||
     !currentProof(target.screen)||target.screen.letter!==!!pair||typeof guard?.final!=='function'||
     pair&&(typeof guard.beforeLetter!=='function'||target.screen.answers.length!==pair.count)||
     typeof guard.beforeApplication!=='function'||typeof guard.budget?.canSend!=='function')bail()
  const query=pair?null:citySearch(place)
  const g={url,pair,layout,query,locked:false,bad:false,files:[]}
  if(attended!==undefined){
    if(pair||!guard.beforeUpload||typeof attended?.current!=='function'||
      typeof attended.waitForApplicant!=='function'||typeof attended.acquirePointer!=='function'||
      typeof attended.finishFrames!=='function'||attended.current()!==true)bail()
    g.attended=Object.freeze({...attended})
    g.childRequests=0
    const present=()=>!g.bad&&g.attended.current()===true&&!page.isClosed()
    await page.setCacheEnabled(false)
    g.resources=attendedResources(page,present)
  }
  const record={page,guard,target:structuredClone(target),source:target,connected:()=>true}
  if(!pair&&guard.beforeUpload){
    record.bound=senderCallbacks(guard,()=>record.connected()&&currentProof(target.screen)&&
      isDeepStrictEqual(record.target,target))
    guard=record.bound.guard
  }
  const live=()=>record.connected()&&(!g.resources||g.resources.healthy())&&(!record.bound||record.bound.connected())&&!g.verificationRequired&&!g.bad&&g.active?.()&&page.url()===url&&currentProof(target.screen)
  const active=()=>live()&&(guard.budget.canSend()===true||guard.preparing?.()===true)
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
  const respond=async req=>{
    try{
      if(g.attended){
        if(!g.resources.healthy())bail()
        if(verificationResource(req)){
          if(page.url()===url&&g.resources.accept(req))return await req.continue()
          if(page.url()===url&&g.childRequests<160&&g.resources.child(req,g.attended.manualActive)){
            g.childRequests++
            return await req.continue()
          }
          if(needsEmployerCheck(req)||req.method()==='POST')g.verificationRequired=true
          return await req.abort()
        }
      }
      if(!pair&&req.frame()===page.mainFrame()&&needsEmployerCheck(req)){
        g.verificationRequired=true
        if(g.locked)g.bad=true
        return await req.abort()
      }
      const u=new URL(req.url()),main=req.frame()===page.mainFrame(),nav=req.isNavigationRequest()
      const direct=main&&!req.redirectChain().length&&!u.username&&!u.password&&!u.hash
      const fetching=direct&&!nav&&['fetch','xhr'].includes(req.resourceType())
      if(req.method()==='GET'){
        if(!g.locked&&direct){
          if(nav&&u.href===url&&!g.opened){record.navigated=true;g.opened=true;return await req.continue()}
          if(!nav&&u.origin==='https://job-boards.cdn.greenhouse.io'&&!u.search&&/\.(?:m?js|css|json|woff2?|webp)$/i.test(u.pathname))return await req.continue()
          if(!g.setup&&isSetup(req,!!pair)){g.setup=req;return await req.continue()}
          if(!g.attended&&!nav&&['www.recaptcha.net','www.gstatic.com','www.google.com'].includes(u.hostname)&&u.protocol==='https:'&&req.resourceType()==='script')return await req.continue()
        }
        if((!pair||pair.city)&&fetching&&active()&&!g.lookup&&u.origin===geocode&&u.pathname==='/v1/autocomplete'&&
           u.searchParams.get('text')===(query??place)&&u.searchParams.getAll('text').length===1&&
           [...u.searchParams.keys()].every(k=>['api_key','text','lang','layers'].includes(k))){
          g.lookup=req;return await req.continue()
        }
        if(direct&&nav&&g.postSent&&!g.document&&u.href===done&&g.active?.()&&!g.bad){
          g.document=req
          // Keep the original response available until its body has been checked.
          if(!await until(g,()=>g.accepted!==undefined,3000)||!g.accepted||!g.active())return await req.abort()
          if(g.attended&&(await g.attended.finishFrames()!==true||!g.attended.current()||!g.active()||g.bad))bail()
          return await req.continue()
        }
        if(main&&nav)g.bad=true
        return await req.abort()
      }
      if(req.method()==='OPTIONS'&&![storage+'/',post].includes(u.href))return await req.abort()
      if(!active()||nav||req.redirectChain().length||![storage+'/',post].includes(u.href)){
        if(!g.locked)g.unexpectedWrite=true
        bail()
      }
      if(req.method()==='OPTIONS'&&req.headers().origin===new URL(url).origin&&req.headers()['access-control-request-method']==='POST'&&
         (u.href===post?g.clicked&&!g.post:g.ready&&!g.ready.req)){
        if(u.href===post&&g.button)g.preflight=req
        return await req.continue()
      }
      if(req.method()!=='POST'||!fetching||!req.hasPostData())bail()
      const type=req.headers()['content-type']||''
      if(u.href===storage+'/'){
        const file=g.ready
        if(!file||file.req||g.clicked||!/^multipart\/form-data;\s*boundary=/i.test(type))bail()
        file.req=req
        const body=await req.content()
        if(!body||body.length>file.bytes.length+65536)bail()
        file.bodyRead=true
        const form=await new Response(body,{headers:{'Content-Type':type}}).formData()
        file.mismatch=file.config.mismatch(form)
        if(file.mismatch)bail()
        file.fieldsChecked=true
        file.attachment=await reviewedUpload(req.url(),form,file.name,file.bytes)
        if(!file.attachment||!active()||file!==g.ready)bail()
        if(guard.beforeUpload){
          // The attended worker has already reserved this attempt. Its local
          // gate verifies the selected file and original form before release.
          if(pair||!g.verifyUpload||(!g.attended&&!await g.verifyUpload())||!active())bail()
          const intact=()=>live()&&g.ready===file&&file.req===req&&!g.clicked
          file.authorizing=true
          if(!await guard.beforeUpload(intact,g.verifyUpload)||!intact()||!guard.budget.canSend())bail()
          file.authorized=true
          if(!await g.verifyUpload()||!intact()||!guard.budget.canSend())bail()
        }
        file.sent=true
      }else{
        if(!g.clicked||g.files.length!==(pair?2:1)||!g.files.every(f=>f.uploaded)||g.post||!/^application\/json(?:;|$)/i.test(type))bail()
        if(g.button&&performance.now()>=g.requestDeadline){
          g.clickIssue='application_request_timeout'
          bail()
        }
        g.post=req
        if(g.button&&(!await clickObserved(page,g)||!active()||performance.now()>=g.requestDeadline))bail()
        const body=await req.content()
        if(!body||body.length>100000)bail()
        const raw=new TextDecoder('utf-8',{fatal:true}).decode(body),payload=JSON.parse(raw)
        if(JSON.stringify(payload)!==raw||Object.keys(payload).some(k=>!['job_application','g-recaptcha-enterprise-token','fingerprint'].includes(k))||
           payload.job_application?.from_job_board_renderer!==true||payload.job_application.mapped_url_token!==null||
           payload.job_application.appcast_click_id!==null||!matchesApplication({...g.expected,attachment:g.files[0].attachment,letterAttachment:g.files[1]?.attachment},u.href,payload,undefined,g.layout))bail()
        g.packetChecked=true
        const withinDeadline=()=>!g.button||performance.now()<g.requestDeadline
        if(!active()||!guard.budget.canSend()||!withinDeadline())bail()
        if(await guard.beforeApplication()===false||!active()||!guard.budget.canSend())bail()
        if(!withinDeadline()){
          g.clickIssue='application_authorization_timeout'
          bail()
        }
        g.postSent=true
      }
      return await req.continue()
    }catch{
      g.bad=true
      await req.abort().catch(()=>{})
    }
  }
  record.witnessed=await installDeliverySender({page,url,respond,guard})
  page.on('requestfailed',req=>{
    if(req===g.setup)g.setupFailed=true
    if(req===g.preflight&&!g.post){
      g.clickIssue='application_preflight_failed'
      g.bad=true
    }
    const file=g.files.find(f=>f.req===req)
    if(file?.sent){
      file.responseIssue??='attachment_network'
      g.bad=true
    }
  })
  page.on('response',async res=>{
    try{
      const req=res.request()
      if(req===g.setup){
        g.config=await setupFor(res,!!pair).catch(()=>null)
        if(!g.config)g.bad=true
      }
      if(req===g.lookup)g.city=selectedCity(await json(res,262144),place,!!query)
      const file=g.files.find(f=>f.req===req)
      if(file){
        if(file.responseSeen||!file.sent||file!==g.ready){
          file.responseIssue='attachment_replay'
          bail()
        }
        file.responseSeen=true
        const issue=await uploadResponseIssue(res,file)
        if(issue||!active()||file!==g.ready){
          file.responseIssue??=issue||'attachment_expired'
          bail()
        }
        file.uploaded=true
      }
      if(req===g.post&&g.postSent)g.responseOK=clean(res,[200,201])
      if(req===g.document)g.confirmed=clean(res,[200])&&/^text\/html(?:;|$)/i.test(res.headers()['content-type'])
    }catch{g.bad=true}
  })
  if(!pair&&guard.beforeUpload)attached.set(g,record)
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
// Keep acceptance, navigation and stable rendered evidence separate.
// No interaction with the form is allowed during receipt observation.
export async function verifyConfirmation(page,g,active){
  const url=g.url+'/confirmation'
  if(!active()||!g.postSent||!await until(g,()=>g.accepted!==undefined,5500)||!g.accepted||
     !active()||!await until(g,()=>g.confirmed&&page.url()===url,4000))return false
  const current=()=>active()&&!g.bad&&g.postSent&&g.accepted===true&&g.responseOK===true&&
    g.confirmed===true&&page.url()===url
  // Check through 750 ms after the first visible match. A late failure
  // or a lost budget during the last DOM read invalidates the result.
  for(let sample=0;sample<4;sample++){
    await wait(250)
    if(!current()||!await page.evaluate(confirmation)||!current())return false
  }
  return true
}
async function uploaded(g,file,ms){
  const ok=await until(g,()=>file.uploaded,ms)
  if(!ok&&!g.bad&&file.sent)file.responseIssue??='attachment_timeout'
  return ok
}
function attachLetter(doc){
  const form=document.querySelector('form#application-form')
  const input=form?.querySelector('input#cover_letter[type=file]:enabled')
  if(!input||input.form!==form||form.querySelectorAll('input[type=file]').length!==1)return false
  const dt=new DataTransfer()
  dt.items.add(new File([Uint8Array.from(atob(doc.data),c=>c.charCodeAt(0))],doc.name,{type:'application/pdf'}))
  input.files=dt.files
  input.dispatchEvent(new Event('change',{bubbles:true}))
  return input.files?.length===1&&input.files[0].name===doc.name&&input.files[0].size===doc.size
}
// One reviewed range uses individually required checkboxes. Preserve the
// employer's normal button validation and accept only the three unselected
// boxes in that exact group as missing. Never bypass native submission.
function readyToClick(range){
  const f=document.getElementById('application-form'),button=f?.querySelector('button[type=submit]')
  if(!button||button.disabled||button.getAttribute('aria-disabled')==='true'||f.querySelector('[aria-invalid=true]'))return false
  if(!range)return f.checkValidity()
  const boxes=[...f.querySelectorAll('input[type=checkbox]')]
  if(boxes.length!==4||boxes.some((el,i)=>el.id!==range.ids[i]||el.name!==range.name||!el.required||
     el.disabled||el.checked!==(i===range.choice)))return false
  return [...f.elements].every(el=>!el.willValidate||el.validity.valid||
    boxes.includes(el)&&!el.checked&&el.validity.valueMissing&&!el.validity.customError)
}
// Server-only progress, never a delivery outcome. Return a fixed label only.
// Never record request details, employer text, errors, identifiers or values.
export function stopStage(g){
  // healthy() also becomes false on ANY gate failure. That alone
  // says nothing about an employer verification requirement.
  if(g.verificationRequired||g.resources?.failed?.())return 'employer_verification'
  if(g.attended?.current&&g.attended.current()!==true)return 'viewer_disconnected'
  if(g.resourceTimeout)return 'resource_timeout'
  if(g.fieldIssue)return 'form_answers'
  if(!g.expected){
    if(!g.pair||g.pair.city){
      if(!g.lookup)return 'before_city_lookup'
      if(!g.city)return 'city_response'
      if(!g.cityChecked)return 'city_selection'
    }
    return 'form_answers'
  }
  const file=g.ready
  if(file&&!file.uploaded){
    if(!file.req)return 'attachment_input'
    if(!file.bodyRead)return 'attachment_body'
    if(!file.fieldsChecked)return file.mismatch||'attachment_fields'
    if(!file.sent){
      if(file.authorized)return 'attachment_recheck'
      if(file.authorizing)return 'attachment_authorization'
      return 'attachment_verification'
    }
    return file.responseIssue||'attachment_response'
  }
  if(g.clickIssue)return g.clickIssue
  if(!g.clicked)return 'form_readback'
  if(!g.post)return 'application_request'
  if(!g.packetChecked)return 'application_payload'
  if(!g.postSent)return 'application_authorization'
  if(!g.accepted||!g.responseOK)return 'application_response'
  return 'confirmation'
}
// Fixed labels only. Do not include browser text, network data or user fields.
function verificationStop(stage,reason=stage==='employer_verification'?'verification':'unverified'){
  console.warn('Greenhouse delivery stopped',stage)
  return {reason}
}

// Poll the same blank document only. No reload, field entry, upload or
// dispatch while waiting. One shared deadline covers hydration and setup.
export async function verifyBlank(page,g,meta,inspectForm){
  const {screen,...view}=meta,paired=!!g.pair
  view.screened=true
  const end=performance.now()+(paired?2200:phoneReadyMs)
  const invalid=()=>{
    if(g.verificationRequired||g.resources&&!g.resources.healthy())return 'employer_verification'
    if(g.unexpectedWrite)return 'unexpected_write'
    if(g.setupFailed)return 'setup_network'
    if(g.config===null)return 'setup_invalid'
    if(g.bad||g.locked)return 'request_blocked'
    if(page.url()!==g.url||meta.url!==g.url)return 'destination_changed'
    if(!!meta.withLetter!==paired)return 'document_selection'
    if(!currentProof(screen))return 'proof_expired'
  }
  for(;;){
    const issue=invalid()
    if(issue)return verificationStop(issue)
    const shape=await page.evaluate(twoStepShape,g.pair,true,false,g.layout?.authorization)
    if(shape!==true&&(paired||shape!=='phone_pending'))return verificationStop('form_structure')
    const check=await page.evaluate(inspectForm,view)
    if(check.reason||check.letter!==paired)return verificationStop('form_inspection',check.reason||'changed')
    const changed=invalid()
    if(changed)return verificationStop(changed)
    if(performance.now()>=end&&g.resources&&!g.resources.settled())return verificationStop('employer_verification')
    if(performance.now()>=end)
      return verificationStop(shape!==true?'phone_loading':g.setup?'setup_timeout':'setup_missing')
    if(shape===true&&g.config&&(!g.resources||g.resources.settled()))return null
    await wait(100)
  }
}

// A normal resource may still be loading after storage responds. Wait
// only while this same attended page is healthy. Never retry an action.
export async function settledForProgress(page,g){
  const live=()=>!g.bad&&!g.verificationRequired&&g.resources.healthy()&&
    page.url()===g.url&&(!g.active||g.allowed())
  if(!live()||await applicantStep(page,g)!=='monitoring'||!live())return false
  if(g.resources.settled())return true
  const end=performance.now()+2000
  while(live()){
    if(performance.now()>=end){g.resourceTimeout=true;return false}
    if(g.resources.settled()){
      return await applicantStep(page,g)==='monitoring'&&live()&&g.resources.settled()
    }
    await wait(50)
  }
  return false
}

export async function driveTwoStep(page,g,meta,docs,guard,inspectForm,progress,reviewedFiles){
  if(!g.pair&&guard.beforeUpload){
    guard=continuations.get(g)
    continuations.delete(g)
    if(!guard||!guard.preparing())return held
  }
  const {screen,...view}=meta,paired=!!g.pair
  view.screened=true
  if(g.attended&&await applicantStep(page,g)!=='monitoring')return verificationStop('employer_verification')
  const stop=await verifyBlank(page,g,meta,inspectForm)
  if(stop)return stop
  const report=await screenPage(page,view)
  const matches=g.layout?report.screen&&!report.blocked&&!report.reason&&isDeepStrictEqual(report.questions,g.layout.questions):
    menuLayout(view,{...report,literalMultipart:false,letter:paired})
  if(!matches||report.digest!==screen.digest)return {reason:'changed'}
  const {first,last,email,phone}=docs,contact={first,last,email,phone}
  if(!first||!last||!email||!/^\d{10}$/.test(phone)||screen.answers[0]!=='United States +1'||
     !paired&&!['Yes','No'].includes(screen.answers.at(-1)))return {reason:'questions'}
  let range=null
  if(g.pair?.ranges){
    const index=report.questions.findIndex(q=>q.kind==='range')
    const {key,choices}=report.questions[index],choice=choices.indexOf(screen.answers[index])
    if(choice<0)return {reason:'questions'}
    view.radioNames=[key]
    range={name:key,choice,ids:g.pair.options[key.slice(9,-2)].map(id=>key+'_'+id)}
  }
  for(const kind of paired?['resume','coverLetter']:['resume']){
    const bytes=Buffer.from(reviewedFiles===undefined?await makePdf(docs,kind):reviewedFiles[kind]),name=filename(docs,kind)
    g.files.push({name,bytes,config:paired?g.config[kind]:g.config})
  }
  const [resume,letter]=g.files
  const doc=file=>({name:file.name,size:file.bytes.length,data:file.bytes.toString('base64')})
  if(g.verificationRequired)return verificationStop('employer_verification')
  g.locked=true
  let dispatched=false,confirmed=false,automatic
  try{
    await guard()
    if(g.verificationRequired)return verificationStop('employer_verification')
    if(g.bad||page.url()!==g.url||!currentProof(screen)||!await page.evaluate(twoStepShape,g.pair,false,false,g.layout?.authorization)||
      g.bad||page.url()!==g.url)return verificationStop('pre_dispatch_change')
    const notify=async stage=>{
      if(!progress)return true
      if(!g.attended)return viewStep(page,g.url,progress,stage)
      if(!await settledForProgress(page,g))return false
      return await progress(stage)===true&&g.resources.healthy()
    }
    if(!await notify('form'))return held
    if(g.verificationRequired)return verificationStop('employer_verification')
    if(!guard.beforeUpload){
      if(await guard.final()===false)return held
      dispatched=true
    }else if(paired||!guard.preparing?.())return held
    const outcome=await observeReceipt(guard.budget,async active=>{
      g.active=active
      if(!g.allowed())return held
      if(guard.beforeUpload&&!paired){
        automatic=await automaticForm(page,g.url,guard,g.allowed,g.original)
        await automatic.start()
      }
      const checkpoint=async()=>{if(!g.allowed())bail();if(automatic)await automatic.check()}
      const filledScreen=await fillScreen(page,meta,checkpoint,g.query,automatic?checkpoint:undefined)
      const {answers}=filledScreen
      if(g.layout&&!answers){
        g.fieldIssue=filledScreen.reason==='changed'?'changed':'questions'
        return {reason:g.fieldIssue}
      }
      const cityMatches=async()=>!g.query||
        !!g.city&&await cityReadback(page)===g.city.label
      g.cityChecked=await cityMatches()
      const unchanged=async()=>await checkDropdowns(page,answers)&&await cityMatches()&&
        (await page.evaluate(questionControls,meta.provider,'verify',answers))?.ok&&g.allowed()
      if(!answers||!g.cityChecked||!g.allowed()||(!paired||g.pair.city)&&!await until(g,()=>g.city,1100)||!await unchanged())return held
      if(!g.attended&&progress&&(!await notify('answers')||!await unchanged()))return held
      g.expected={contact,city:g.city,destination:g.url,screen,questions:report.questions}
      if(guard.beforeUpload){
        if(!await page.evaluate(twoStepShape,null,false,false,g.layout?.authorization))return held
        await automatic.contact(inspectForm,view,contact,unchanged)
        if(g.attended){
          if(!progress||!await notify('answers'))return held
          await automatic.check()
          if(!await unchanged()||!await page.evaluate(twoStepShape,null,false,false,g.layout?.authorization)||
             !(await page.evaluate(inspectForm,view,contact,'readContact'))?.checked)return held
        }
        g.verifyUpload=async()=>{
          await automatic.check()
          if(!g.allowed()||!await unchanged()||!await page.evaluate(twoStepShape,null,false,true,g.layout?.authorization))return false
          const read=await page.evaluate(inspectForm,view,{...contact,resume:doc(resume)},'beforeUpload')
          return read?.checked===true&&g.allowed()
        }
      }
      g.ready=resume
      const filled=automatic?await automatic.attach(inspectForm,view,{...contact,resume:doc(resume)},unchanged):
        await page.evaluate(inspectForm,{...view,deferLetter:paired},{...contact,resume:doc(resume)})
      if(filled.reason||filled.letter!==paired||!await uploaded(g,resume,guard.beforeUpload?16000:5000)||!g.allowed())return held
      g.ready=null
      if(paired){
        await page.waitForFunction(()=>!document.querySelector('#application-form input#resume[type=file]'),{timeout:1500})
        if(!await unchanged()||await guard.beforeLetter()===false||!g.allowed())return held
        g.ready=letter
        if(!await page.evaluate(attachLetter,doc(letter))||!await uploaded(g,letter,5000)||!g.allowed())return held
        g.ready=null
      }
      await wait(350)
      if(!await unchanged())return held
      if(progress&&(!await notify('attached')||!await unchanged()))return held
      const ready=await page.evaluate(inspectForm,{...view,uploadedName:resume.name,uploadedLetter:letter?.name})
      if(ready.reason||ready.letter!==paired||!await page.evaluate(readyToClick,range)||!g.allowed())return held
      if(automatic)await automatic.check()
      if(progress&&!await progress('checking'))return held
      if(progress&&guard.beforeUpload&&!paired){
        if(!await clickOnce(page,g,async()=>{
          if(!await unchanged())return false
          await automatic.check()
          const final=await page.evaluate(inspectForm,{...view,uploadedName:resume.name})
          return !final.reason&&final.letter===false&&await page.evaluate(readyToClick,range)&&g.allowed()
        }))return held
      }else{
        g.clicked=true
        await page.click('#application-form button[type=submit]')
      }
      if(!await verifyConfirmation(page,g,active))return held
      return {reason:'confirmed',receiptVerified:true,letter:paired,...(paired?{bothFilesVerified:true}:{}),contact:['First name','Last name','Email','Phone'].map((question,i)=>
        ({question,answer:[first,last,email,phone][i]})),responses:answers.fields.map((field,i)=>({question:field.label,answer:answers.answers[i]}))}
    })
    confirmed=outcome?.reason==='confirmed'
    return outcome
  }catch{return held}
  finally{
    g.active=null
    await automatic?.dispose()
    if(g.button)void g.button.evaluate(read=>read('dispose')).catch(()=>{}).finally(()=>g.button.dispose().catch(()=>{}))
    if((dispatched||guard.beforeUpload)&&!confirmed){
      g.stoppedAt=stopStage(g)
      console.warn('Greenhouse delivery stopped',g.stoppedAt)
    }
    g.verifyUpload=null;g.expected=null;g.config=null;g.ready=null;g.files=[]
  }
}
