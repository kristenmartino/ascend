import {drive,submitInViewer} from '../employer-browser.mjs'
import {attachTwoStep} from '../greenhouse-two-step.mjs'
import {restrictDelivery} from '../receipt-evidence.mjs'
import {requestBudget} from '../delivery-budget.mjs'

// The host supplies a private authenticated page before navigation and
// owns its shutdown. Never fall back to another tab or another adapter.
export async function attended(page,viewer,{card,check,upload,final},budget=requestBudget()){
  const {target,docs,files}=card
  const current=()=>!page.isClosed()&&viewer.current()===true
  let reserved=false,uploading=false
  const preparing=()=>!uploading&&current()&&budget.canSend()
  const canSend=()=>uploading&&current()&&budget.canSend()
  const guard=Object.assign(async()=>{if(!preparing())throw Error()},{
    preparing,final:()=>{throw Error()},
    budget:{...budget,canSend,canObserve:()=>current()&&budget.canObserve()},
    beforeFill:async()=>preparing()&&await check()&&preparing(),
    beforeUpload:async(live,verify)=>{
      if(!reserved||!preparing()||!live()||await verify()!==true||!live()||!preparing())throw Error()
      uploading=true
      return canSend()
    },
    beforeApplication:async()=>canSend()&&await final()&&canSend()
  })
  const progress=async stage=>{
    if(stage==='answers')reserved=await upload()
    return current()&&(stage!=='answers'||reserved)
  }
  const gate=await attachTwoStep(page,target,guard,{...viewer,current},card.questions)
  if(!preparing())throw Error()
  const response=await page.goto(target.url,{waitUntil:'domcontentloaded',timeout:budget.timeout(15000)})
  if(response?.status()!==200||page.url()!==target.url||!preparing())throw Error()
  await page.waitForSelector('form#application-form',{timeout:4000})
  const original=await page.evaluateHandle(()=>[document,document.querySelector('form#application-form')])
  try{
    const result=await submitInViewer({page,gate,original,current},{target,docs,twoStep:true},guard,progress,files)
    return {...result,stop:gate.stoppedAt}
  }finally{await original.dispose().catch(()=>{})}
}

// Simple single-request form. The existing multipart guard compares the
// actual body to every field and file before it releases the one POST.
export async function literal(page,current,{card,check,upload,final},budget=requestBudget()){
  const {target,docs,files}=card
  await restrictDelivery(page,target.url,r=>r.url()===target.url)
  const response=await page.goto(target.url,{waitUntil:'domcontentloaded',timeout:budget.timeout(15000)})
  if(response?.status()!==200||page.url()!==target.url||!current()||!await check())throw Error()
  let allowed=false
  const live=()=>current()&&budget.canSend()
  const guard=Object.assign(async()=>{if(!live())throw Error()},{
    final:async()=>allowed=live()&&await final()&&live(),
    budget:{...budget,canSend:()=>allowed&&live(),canObserve:()=>current()&&budget.canObserve()}
  })
  const result=await drive(page,{...target,title:docs.title,withLetter:target.screen.letter},docs,
    async()=>{if(!live()||!await upload()||!live())throw Error()},guard,files)
  return {...result,receiptVerified:result.reason==='confirmed'}
}
