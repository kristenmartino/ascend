import {readFile,unlink,statfs,mkdtemp,writeFile,rename} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {pathToFileURL,fileURLToPath} from 'node:url'
import puppeteer from 'puppeteer-core'
import chrome from '@sparticuz/chromium'
import {prepareWithLogin} from './portal.mjs'
import {reviewedPlan} from '../executor/reviewed.mjs'
import {Halt} from '../executor/observe.mjs'

let seq=0,diag=[]
async function rpc(data){
 const k=++seq
 const path='/dev/shm/'
 await writeFile(path+'pending',JSON.stringify({...data,diag}),{mode:0o600})
 await rename(path+'pending',path+'out'+k)
 while(Date.now()<deadline){
   try{
     const r=await readFile(path+'in'+k,'utf8')
     await unlink(path+'in'+k)
     return JSON.parse(r)
   }catch(e){if(e.code!=='ENOENT')throw e}
   await new Promise(done=>setTimeout(done,200))
 }
 throw new Halt('expired')
}
const file='/dev/shm/task.json'
let state='setup',deadline=0,receipt
try{
 if((await statfs('/dev/shm')).type!==0x01021994)throw Error()
 const input=JSON.parse(await readFile(file,'utf8'))
 await unlink(file)
 const root=await mkdtemp('/dev/shm/account-')
 const entry=pathToFileURL(createRequire(import.meta.url).resolve('@sparticuz/chromium'))
 const {inflate}=await import(new URL('lambdafs.js',entry))
 const libs=await inflate(fileURLToPath(new URL('../bin/al2023.tar.br',entry)))
 const args=chrome.args.filter(x=>!/^--(disable-site-isolation|disable-features=|disable-web-security|allow-running-insecure-content|single-process)/.test(x))
 const launch=async options=>puppeteer.launch({...options,executablePath:await chrome.executablePath(),headless:'shell',pipe:true,
   args:[...args,'--disable-background-networking','--disable-quic','--disable-sync','--disable-dev-shm-usage','--site-per-process'],
   env:{HOME:root,PATH:process.env.PATH,FONTCONFIG_PATH:'/tmp/fonts',LD_LIBRARY_PATH:libs+'/lib'}})

 const {scope}=input
 deadline=scope.expires
 state=await prepareWithLogin({...input,root,launch,stage:x=>state=x},async({browser,current})=>{
   state='posting'
   const driver=await signedPage({browser,current,scope,reviewHistory:async text=>(await rpc({view:{history:true,text,fields:[],buttons:[]}})).kind==="draft",diagnostic:x=>diag.push(x)})
   state='draft'
   const deliver=scope.delivery===true
   const verdict=await prepareSession({page:driver.page,driver,current,
    vision:({images,scene})=>rpc({images:images.map(i=>i.toString('base64')),scene}),
    review:deliver?reviewedPlan(input.inventory,input.packet):(view,readback)=>rpc({view,readback}),
    authorize:deliver?async gate=>(await rpc({gate})).allow===true:undefined})
   if(deliver&&verdict?.state==='confirmed')receipt=verdict.proof
   return 'closed'
 },scope.signOut===true?browser=>signOutDraft(browser,scope,x=>diag.push(x)):undefined)
}catch(e){state+=' '+(e instanceof Halt?e.message:e.name)}
await writeFile('/dev/shm/end',JSON.stringify({state,receipt}),{mode:0o600})
import {signedPage,signOutDraft} from '../adapters/workday-controls.mjs'
import {prepareSession} from '../executor/prepare-session.mjs'
