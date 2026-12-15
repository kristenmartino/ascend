import {createHash} from 'node:crypto'
import {browserCheck} from '../../browser-check.mjs'
import {launchBrowser} from '../../employer-browser.mjs'
export const config={maxDuration:60}
export default async function check(req,res){
  res.setHeader('Cache-Control','private, no-store')
  if(req.method!=='POST'||createHash('sha256').update(req.headers['x-check']||'').digest('hex')!=='2ebad958a8d2e190c310ef8c33e85b8066540367d588f1e08a05f9c589db2333')return res.status(401).end()
  let browser
  try{
    browser=await launchBrowser()
    const result=await browserCheck(browser)
    res.status(200).json(result)
  }catch(e){res.status(500).json({message:String(e.message).slice(0,240)})}
  finally{await browser?.close()}
}
