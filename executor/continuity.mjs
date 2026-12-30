// Host-side, outside the planner. The browser owns its session storage. A
// retained account can serve several postings, but each use needs fresh proof.
import {mkdir,lstat,realpath} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {sessionGuard} from './session.mjs'
import {requireStep as need} from './observe.mjs'
import {hash} from '../review/material.mjs'
const inUse=new Set()
async function privateDir(path){
  await mkdir(path,{recursive:true,mode:0o700})
  const st=await lstat(path)
  need(st.isDirectory()&&st.uid===process.getuid()&&!(st.mode&0o077)&&await realpath(path)===path,'storage')
}
export async function withPortal({root,scope,launch,attest,signIn,now=Date.now},use,finish){
  const expected=Object.freeze({...scope})
  const {applicant,portal,account,tenant,expires}=expected
  need(tenant?.trim()&&new URL(portal).origin===portal&&Number.isSafeInteger(expires)&&now()<expires,'session')
  let browser
  const current=sessionGuard(expected,async()=>{
    const proof=await attest(browser,expected)
    if(proof?.tenant===tenant)return proof
  },now)
  const dir=join(resolve(root),hash({applicant,portal,tenant,account}))
  need(!inUse.has(dir),'busy')
  inUse.add(dir)
  try{
    await privateDir(resolve(root))
    await privateDir(dir)
    // Browser process singleton also protects this directory across workers.
    browser=await launch({userDataDir:dir})
    const initial=await attest(browser,expected)
    let restored=true
    if(initial?.signedIn===false){
      need(initial.tenant===tenant&&initial.portal===portal&&initial.challenge===false&&
        initial.applicant===applicant&&initial.account===account&&initial.priorApplication===false&&
        now()<expires&&typeof signIn==='function','login')
      need(await signIn(browser,expected)===true,'login')
      restored=false
    }else need(initial?.signedIn===true&&initial.tenant===tenant&&initial.portal===portal&&
      initial.account===account&&initial.applicant===applicant&&initial.challenge===false&&initial.priorApplication===false,'session')
    need(await current(),'session')
    const result=await use({browser,current,restored})
    need(await current(),'session')
    if(finish)await finish(browser)
    return result
  }finally{
    try{await browser?.close()}finally{inUse.delete(dir)}
  }
}
