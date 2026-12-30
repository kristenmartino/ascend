import {readFile,unlink,statfs,mkdtemp,writeFile,rename} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {pathToFileURL,fileURLToPath} from 'node:url'
import puppeteer from 'puppeteer-core'
import chrome from '@sparticuz/chromium'
import {portal} from './rehearsal.mjs'
import {accountStep} from './portal.mjs'
import {Halt} from '../executor/observe.mjs'

const file='/dev/shm/task.json'
let state='setup',stop
async function announce(name){
 await writeFile('/dev/shm/status.tmp',name,{mode:0o600})
 await rename('/dev/shm/status.tmp','/dev/shm/status')
}
async function waitForLink(scope){
 await announce('pending')
 while(Date.now()<scope.expires){
   try{
     const value=await readFile('/dev/shm/activation','utf8')
     await unlink('/dev/shm/activation')
     return value
   }catch(e){if(e.code!=='ENOENT')throw e}
   await new Promise(done=>setTimeout(done,250))
 }
 throw Error('expired')
}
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
 state=input.phase==='activation'?'activation':'home'
 const mock=input.scope.mode==='rehearse'?portal(input.scope,'/dev/shm/site'):null
 state=await accountStep({...input,root,launch,stage:s=>{
   if(s.startsWith('throttled:'))stop=s
   state=s
 },mock,awaitLink:()=>waitForLink(input.scope)})
}catch(e){
 if(e instanceof Halt&&['challenge','identity','form'].includes(e.message))state=e.message
}
process.stdout.write(stop||state)
await announce('done')
