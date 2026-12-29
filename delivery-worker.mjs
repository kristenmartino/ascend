import {reviewedRenderer} from './greenhouse-packet.mjs'
// This process has no storage credentials or permission to issue grants.
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'
import {workerChannel} from './delivery-channel.mjs'
import {deliveryView} from './delivery-view.mjs'
import {attachTwoStep} from './greenhouse-two-step.mjs'
import {submitInViewer} from './employer-browser.mjs'
import {viewerOrigin} from './viewer-state.mjs'
import {boardMatches,reviewedQuestions} from './greenhouse-menus.mjs'

const require=createRequire(import.meta.url)
let browser,port
async function start(){
  const {run,origin,deadline,sendBy}=JSON.parse(await readFile('delivery.json','utf8'))
  const duration=deadline-Date.now(),limit=performance.now()+duration
  if(!viewerOrigin(origin)||!Number.isSafeInteger(deadline)||!Number.isSafeInteger(sendBy)||
    duration<=0||duration>90000||sendBy>deadline||sendBy<=Date.now())throw Error()
  const remaining=()=>Math.max(0,Math.floor(Math.min(deadline-Date.now(),limit-performance.now())))
  const cutoff=limit-(deadline-sendBy)
  const eligible=()=>Date.now()<sendBy&&performance.now()<cutoff
  const running=()=>remaining()>0&&browser.connected
  const expire=setTimeout(()=>process.exit(1),duration)
  expire.unref()
  const {default:chrome}=await import('@sparticuz/chromium')
  const {default:puppeteer}=await import('puppeteer-core')
  const entry=pathToFileURL(require.resolve('@sparticuz/chromium'))
  const {inflate}=await import(new URL('lambdafs.js',entry))
  const libs=await inflate(fileURLToPath(new URL('../bin/al2023.tar.br',entry)))
  const args=chrome.args.filter(x=>!x.startsWith('--disable-site-isolation')&&!x.startsWith('--disable-features=')&&!x.startsWith('--disable-web-security')&&!x.startsWith('--allow-running-insecure-content'))
  browser=await puppeteer.launch({executablePath:await chrome.executablePath(),headless:'shell',pipe:true,
    args:[...args,'--disable-background-networking','--disable-quic','--disable-sync','--disable-dev-shm-usage','--site-per-process'],env:{HOME:'/tmp',PATH:process.env.PATH,FONTCONFIG_PATH:'/tmp/fonts',LD_LIBRARY_PATH:libs+'/lib'}})
  const page=await browser.newPage()
  await page.setViewport({width:1280,height:800,deviceScaleFactor:0.75,isMobile:false,hasTouch:false})
  const view=await deliveryView(page,origin,running,eligible)
  const {current,waitForApplicant,manualActive,acquirePointer,finishFrames}=view
  port=view.port
  await new Promise((resolve,reject)=>{
    port.server.once('error',reject)
    port.server.listen(8080,'0.0.0.0',resolve)
  })
  let joined=false,reserved=false,uploading=false
  const channel=workerChannel(run,()=>running()&&(!joined||current()))
  const {request,alive}=channel
  await request('ready')
  const first=performance.now()+14000
  while(!current()&&running()&&eligible()&&performance.now()<first)await sleep(60)
  if(!current()||!eligible()||page.url()!=='about:blank')throw Error()
  joined=true
  const packet=await request('attached')
  const {target}=packet
  if(!alive()||!eligible()||!(packet.reviewed?reviewedRenderer(packet):boardMatches(target.url)&&target.screen.digest===reviewedQuestions))throw Error()
  const preparing=()=>!uploading&&alive()&&eligible()
  const canSend=()=>uploading&&alive()&&eligible()
  const guard=Object.assign(async()=>{if(!preparing())throw Error()},{
    preparing,final:()=>{throw Error()},
    budget:{canSend,canObserve:alive,observationMs:remaining,timeout:max=>Math.min(max,remaining())},
    beforeFill:async()=>preparing()&&await request('fill')===true&&preparing(),
    beforeUpload:async(live,verify)=>{
      // The authenticated answers acknowledgement covers this file. Check
      // the retained document locally. Never request a second authorization.
      if(!reserved||!preparing()||!live()||await verify()!==true||!live()||!preparing())throw Error()
      uploading=true
      return canSend()
    },
    beforeApplication:async()=>canSend()&&await request('application')===true&&canSend()
  })
  const progress=async stage=>{
    if(!alive()||await request(stage==='attached'?'attachedFile':stage)!==true||!alive())return false
    if(stage==='answers')reserved=true
    return true
  }
  let gate,result={reason:'uncertain'}
  try{
    gate=await attachTwoStep(page,target,guard,{current,waitForApplicant,manualActive,acquirePointer,finishFrames},packet.reviewed?packet.questions:undefined)
    if(!preparing())throw Error()
    const response=await page.goto(target.url,{waitUntil:'domcontentloaded',timeout:Math.min(15000,remaining())})
    if(response?.status()!==200||page.url()!==target.url||!preparing())throw Error()
    await page.waitForSelector('form#application-form',{timeout:4000})
    const original=await page.evaluateHandle(()=>[document,document.querySelector('form#application-form')])
    view.retain(original,target.url)
    result=await submitInViewer({page,gate,original,current},packet,guard,progress,packet.reviewed?{resume:Buffer.from(packet.files.resume,'base64')}:undefined)
  }catch{}
  // The detached process log is not the service log. Carry only a stage
  // with a failed result, never an exception, document, or request content.
  await request('result',gate?.stoppedAt&&result?.reason!=='confirmed'?
    {reason:result?.reason,stop:gate.stoppedAt}:result)
  // Keep the viewer alive while the service reads the final private event.
  while(alive())await sleep(150)
}
start().catch(()=>{process.exitCode=1}).finally(async()=>{
  port?.close()
  await browser?.close()
}).catch(()=>{process.exitCode=1})
