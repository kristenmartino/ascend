import {reviewedRenderer} from './greenhouse-packet.mjs'
import {createHash,randomBytes} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {viewerOrigin} from './viewer-state.mjs'
import {boardMatches,reviewedQuestions} from './greenhouse-menus.mjs'
import {currentProof} from './screening.mjs'
import {coordinate} from './delivery-channel.mjs'

export const deliveryFiles=Object.freeze((
  'viewer-state.mjs delivery-worker.mjs delivery-channel.mjs delivery-view.mjs viewer-port.cjs delivery.html '+
  'employer-browser.mjs viewer-runner.mjs automatic-form.mjs visible-step.mjs greenhouse-two-step.mjs '+
  'sender-session.mjs sender-callbacks.mjs completion-frame.mjs completion-view.mjs greenhouse-pair.mjs '+
  'greenhouse-menus.mjs employer-questions.mjs screening.mjs us-work.mjs greenhouse-packet.mjs '+
  'application-pdf.mjs delivery-budget.mjs receipt-evidence.mjs lever-preview.mjs submission/engine/lever-observe.mjs '+
  'form-browser.mjs assist.mjs posting.mjs read-posting.mjs quality/employer-site.mjs verification-browser.mjs'
).split(' '))
const denied=Object.freeze({reason:'uncertain'})
function selected(packet){
  const {target,docs,twoStep}=packet
  const {url,provider,screen}=target
  if(packet.reviewed){
    if(!reviewedRenderer(packet))throw Error('Unsupported packet')
    return structuredClone(packet)
  }
  if(twoStep!==true||provider!=='greenhouse'||!boardMatches(url)||!currentProof(screen)||
     screen.digest!==reviewedQuestions||screen.letter!==false||screen.answers.length!==6||
     docs.url!==url||docs.version!==2||docs.reqId!=='105'||docs.title!=='Systems Analyst'||
     docs.company!=='Evio'||!docs.resume||docs.resumeLayout!==undefined&&docs.resumeLayout!=='career-v1')throw Error()
  const {at,letter,digest,answers}=screen
  const {first,last,email,phone,company,title,reqId,version,resume,resumeLayout}=docs
  return structuredClone({twoStep,target:{url,provider,screen:{at,letter,digest,answers}},
    docs:{first,last,email,phone,company,title,reqId,url,version,resume,resumeLayout,coverLetter:''}})
}

// Called by the owner-only, freshly approved single-use route. No lookup,
// promotion of a public viewer, credentials in the VM or fallback sender.
export async function deliverInBrowser(input,guard,progress,viewer){
  const controller=new AbortController(),signal=controller.signal
  let box,timer
  try{
    const packet=selected(input)
    if(typeof viewer!=='function'||viewer.current()!==true||typeof guard!=='function'||
       typeof progress!=='function'||typeof guard.budget?.timeout!=='function')return denied
    const ms=Math.min(guard.budget.observationMs(),guard.budget.timeout(87000)-26000)
    const remaining=guard.budget.timeout(117000)-42500
    if(!Number.isSafeInteger(ms)||ms<8000||!Number.isSafeInteger(remaining)||remaining<8000)return denied
    const end=performance.now()+ms,deadline=Date.now()+ms,sendBy=Math.min(deadline-1000,Date.now()+remaining)
    const current=()=>!signal.aborted&&viewer.current()===true&&performance.now()<end&&Date.now()<deadline
    timer=setInterval(()=>{try{if(current())return}catch{}controller.abort()},80)
    const run=randomBytes(24).toString('hex')
    const name='ascend-delivery-'+run.slice(0,36),tag='ascend-delivery-v1',binding=run,max=120000
    const files=await Promise.all(deliveryFiles.map(async path=>({
      path:path==='delivery.html'?'viewer.html':path,content:await readFile(join(process.cwd(),path))})))
    const {Sandbox}=await import('@vercel/sandbox')
    if(!current())return denied
    box=await Sandbox.create({name,image:'vercel/sandbox/node:24',region:'iad1',timeout:max,
      tags:{mode:tag,binding},persistent:false,ports:[8080],resources:{vcpus:2},
      networkPolicy:{allow:['archive.ubuntu.com','security.ubuntu.com']},signal})

    const origin=box.domain(8080)
    if(box.name!==name||box.persistent!==false||box.tags?.mode!==tag||box.tags.binding!==binding||
       box.routes.length!==1||box.routes[0].port!==8080||!viewerOrigin(origin)||box.status!=='running'||
       !Number.isSafeInteger(box.timeout)||box.timeout<=0||box.timeout>max)return denied
      // Chromium's certificate store needs SQLite on the managed Node 24
    // image. Install the signed OS library before any browser code runs.
    const sources='/tmp/ascend-ubuntu.list'
    const list=['archive.ubuntu.com/ubuntu/ resolute','archive.ubuntu.com/ubuntu/ resolute-updates',
                'security.ubuntu.com/ubuntu/ resolute-security']
      .map(path=>'deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://'+path+' main').join('\n')
    await box.writeFiles([{path:sources,content:Buffer.from(list+'\n')}],{signal})
    const repo=['-o','Dir::Etc::sourcelist='+sources,'-o','Dir::Etc::sourceparts=-']
    for(const args of [['-o','Acquire::Languages=none','-o','APT::Update::Error-Mode=any','update'],
                       ['install','-y','--no-install-recommends','libsqlite3-0']]){
      const apt=await box.runCommand({cmd:'apt-get',args:[...repo,...args],sudo:true,signal})
      if(apt.exitCode!==0)return denied
    }
    await box.updateNetworkPolicy({allow:['registry.npmjs.org']},{signal})
    const installed=await box.runCommand({cmd:'npm',args:['install','--ignore-scripts','--no-audit','--no-fund',
      '--fetch-retries=1','pdf-lib@1.17.1','parse5@8.0.0','puppeteer-core@26.1.0','@sparticuz/chromium@158.0.1'],signal})
    if(installed.exitCode!==0)return denied

    if(!current())return denied
    await box.writeFiles([...files,{path:'delivery.json',content:Buffer.from(JSON.stringify({
      run,origin,deadline,sendBy}))}],{signal})
    await box.updateNetworkPolicy({allow:['job-boards.greenhouse.io','job-boards.cdn.greenhouse.io',
      'boards.greenhouse.io','api-geocode-earth-proxy.greenhouse.io','grnhse-prod-jben-us-east-1.s3.amazonaws.com',
      'www.google.com','www.recaptcha.net','www.gstatic.com']},{signal})
    const grant=async()=>{
      const ticket=randomBytes(32).toString('hex')
      const digest=createHash('sha256').update(ticket).digest('hex'),until=Math.min(deadline,Date.now()+22000)
      await box.writeFiles([{path:'viewer-grant.json',content:Buffer.from(JSON.stringify({digest,until}))}],{signal})
      if(Date.now()>=until)throw Error()
      return {origin,ticket}
    }
    await box.runCommand({cmd:'node',args:['delivery-worker.mjs'],detached:true,signal})
    return await coordinate({box,run,packet,guard,viewer,progress,grant,current,signal})
  }catch{return denied}
  finally{
    clearInterval(timer)
    try{viewer?.retire?.()}catch{}
    controller.abort()
    if(box)await box.stop({signal:AbortSignal.timeout(1200)}).catch(()=>{})
  }
}
