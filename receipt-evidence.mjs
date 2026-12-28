import {parse} from 'parse5'
import {observeReceipt} from './delivery-budget.mjs'

// Match the entire message. Additional copy, including denials, other roles,
// pending states and instructions, needs review. Never log the response.
const positive=/thank you for (?:applying|your application|submitting your application)|(?:your )?application (?:has been |was )?(?:successfully )?(?:received|submitted)|we(?: have|['’]ve)? received your application/i
export const priorReceipt=positive.source
const affirmative=new RegExp('^(?:'+positive.source+')[.!]?$','i')
const normalize=s=>s.replace(/\s+/g,' ').trim()

// Accept only small, inert HTML receipts. No scripts, hidden templates,
// links to another role, error attributes or unreviewed response formats.
export function receiptText(html){
  if(!html||html.length>16384)return ''
  const nodes=[parse(html)],parts=[]
  while(nodes.length){
    const node=nodes.pop()
    if(node.nodeName==='#text')parts.push(node.value)
    else if(node.tagName){
      if(!/^(html|head|body|main|div|section|span|p|h[1-3]|strong|b|br)$/.test(node.tagName))return ''
      for(const {name,value} of node.attrs){
        if(name==='lang'&&node.tagName==='html')continue
        if(name==='id'&&value==='gform_confirmation_message_8')continue
        if(name==='role'&&value==='status')continue
        if(name==='data-testid'&&value==='application-confirmation')continue
        if(name==='class'&&/^(application-confirmation|confirmation|success|posting-page|gform_confirmation_message)$/.test(value))continue
        return ''
      }
    }
    if(node.childNodes)nodes.push(...node.childNodes.reverse())
  }
  const message=normalize(parts.join(' '))
  return affirmative.test(message)?message:''
}

async function responseText(response){
  if(![200,201].includes(response.status())||response.fromCache()||response.fromServiceWorker())return ''
  const h=response.headers()
  if(h.location||h.refresh||!/^text\/html(?:;|$)/i.test(h['content-type'])||Number(h['content-length'])>16384)return ''
  return receiptText(await response.text())
}

// Runs in Chromium. The visible confirmation must account for the whole
// page. Do not accept stale forms, a hidden success, or a separate error.
function onPage(provider){
  const selector=provider==='brooksource'?'#gform_confirmation_message_8,.gform_confirmation_message':
    provider==='lever'?'.application-confirmation,.posting-page,.success,main':
    provider==='greenhouse'?'[data-testid="application-confirmation"],.confirmation,main':
    '.confirmation,[role=status],main,h1,h2'
  const root=document.querySelector(selector)
  if(document.forms.length)return ''
  if(!root||document.querySelector('iframe,[role=alert],[aria-invalid=true],meta[http-equiv="refresh" i]')||
    !root.checkVisibility({opacityProperty:true,visibilityProperty:true})||!root.getClientRects().length)return document.body.innerText.trim()?false:''
  const text=el=>el.innerText.replace(/\s+/g,' ').trim()
  const message=text(root)
  return message.length<=160&&message===text(document.body)?message:false
}

// Supply reviewed names and literal values independently of the intercepted
// request. Chromium may omit attachment bytes. Missing bytes never pass.
async function exactPacket(request,fields){
  const type=request.headers()['content-type']||''
  if(!/^multipart\/form-data;\s*boundary=[a-z0-9_-]+$/i.test(type))return false
  // Some native navigations omit the paused upload or wait for a network
  // response to expose it. Never release an unverified request to read it.
  let timer,bytes
  try{
    bytes=await Promise.race([request.content(),new Promise(resolve=>{timer=setTimeout(resolve,900)})])
  }finally{clearTimeout(timer)}
  if(!bytes?.length||bytes.length>2000000)return false
  const form=await new Response(bytes,{headers:{'content-type':type}}).formData()
  const expected=new Map(fields)
  if(!fields.length||expected.size!==fields.length||expected.has(''))return false
  for(const [name,value] of form){
    if(!expected.has(name))return false
    const reviewed=expected.get(name)
    expected.delete(name)
    if(typeof value==='string'){
      if(typeof reviewed!=='string'||value.replaceAll('\r\n','\n')!==reviewed.replaceAll('\r\n','\n'))return false
    }else if(!reviewed||value.type!=='application/pdf'||value.name!==reviewed.name||value.size!==reviewed.size||
      !Buffer.from(await value.arrayBuffer()).equals(Buffer.from(reviewed.data,'base64')))return false
  }
  return !expected.size
}

// One transport per disposable page. No network reads after preparation
// begins. Reserve the first write synchronously, before any async validation.
const transports=new WeakMap()
export async function restrictDelivery(page,url,read,native=false){
  if(transports.has(page))throw Error('Already restricted')
  const gate={url,native,used:false,invalid:false,locked:false}
  transports.set(page,gate)
  await page.setBypassServiceWorker(true)
  await page.setRequestInterception(true)
  page.on('request',async req=>{
    try{
      const main=req.frame()===page.mainFrame()
      const nav=req.isNavigationRequest()
      if(req.method()==='GET'){
        if(!gate.locked&&(!nav||main&&req.url()===url&&!req.redirectChain().length)&&read(req))return await req.continue()
        if(nav)gate.invalid=true
        return await req.abort()
      }
      if(!gate.active?.()||gate.post||gate.invalid||!main||req.method()!=='POST'||req.url()!==url||
         page.url()!==url||req.redirectChain().length||!req.hasPostData()||native&&!nav||
         !['document','fetch','xhr'].includes(req.resourceType()))throw Error('Unexpected request')
      gate.post=req
      if(!await exactPacket(req,gate.fields)||gate.invalid||page.url()!==url||
         !gate.active?.()||gate.budget.canSend()!==true)throw Error('Unverified request')
      gate.sent=true
      await req.continue()
    }catch{
      gate.invalid=true
      await req.abort().catch(()=>{})
    }
  })
  page.on('response',res=>{
    if(gate.sent&&res.request()===gate.post)gate.proof=responseText(res).catch(()=>'')
  })
  page.on('framenavigated',frame=>{
    if(gate.locked&&frame===page.mainFrame()&&frame.url()!==url)gate.invalid=true
  })
  return gate
}
export function lockDelivery(page,url,guard){
  const gate=transports.get(page)
  if(!gate||gate.used||gate.invalid||gate.url!==url||page.url()!==url||
    typeof guard?.final!=='function'||typeof guard.budget?.canSend!=='function')return false
  gate.used=gate.locked=true
  return true
}

export async function receiptAfterClick(page,meta,fields,guard,click,confirmed){
  const gate=transports.get(page),held={reason:'uncertain'}
  if(!gate?.locked||gate.invalid||gate.authorizing||page.url()!==meta.url||
    gate.url!==meta.url)return {reason:'unverified'}
  gate.authorizing=true
  try{
    if(await guard.final()===false)return held
    return await observeReceipt(guard.budget,async active=>{
      if(!active()||gate.invalid||page.url()!==meta.url||guard.budget.canSend()!==true)return held
      gate.budget=guard.budget
      gate.fields=fields
      gate.active=active
      const result=await click()
      if(!(gate.native?result?.native:result?.submitted))return held
      for(let i=0;i<22&&active();i++){
        await new Promise(resolve=>setTimeout(resolve,500))
        if(!active()||gate.invalid||page.url()!==meta.url)return held
        const message=await page.evaluate(onPage,meta.provider).catch(()=>'')
        if(message===false||!gate.post)return held
        if(!gate.proof)continue
        const expected=await gate.proof
        if(!expected||message&&message!==expected)return held
        if(!message)continue
        // Start the stability window at the first matching render. Time
        // waiting for the page to render is not evidence of a stable receipt.
        for(let sample=0;sample<3;sample++){
          await new Promise(resolve=>setTimeout(resolve,250))
          if(!active()||gate.invalid||page.url()!==meta.url)return held
          if(await page.evaluate(onPage,meta.provider)!==expected||gate.invalid||!active()||page.url()!==meta.url)return held
        }
        return confirmed(result)
      }
      return held
    })
  }catch{return held}
  finally{gate.active=null;gate.fields=null;gate.proof=null}
}
