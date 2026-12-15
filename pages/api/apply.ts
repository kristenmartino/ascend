import {createHash} from 'node:crypto'
import {browserCheck} from '../../browser-check.mjs'
import {launchBrowser,inspectForm} from '../../employer-browser.mjs'
export const config={maxDuration:60}
export default async function check(req,res){
  res.setHeader('Cache-Control','private, no-store')
  if(req.method!=='POST'||createHash('sha256').update(req.headers['x-check']||'').digest('hex')!=='2ebad958a8d2e190c310ef8c33e85b8066540367d588f1e08a05f9c589db2333')return res.status(401).end()
  let browser
  try{
    browser=await launchBrowser()
    const result=await browserCheck(browser)
    const page=await browser.newPage()
    const meta={url:'https://jobs.brooksource.com/jobs/job/a1wcv000001eyypea0-power-bi-developer-waukegan-illinois/',provider:'brooksource',title:'Power BI Developer',number:'JN -112026-593681',withLetter:false}
    await page.setRequestInterception(true)
    page.on('request',r=>{
      const u=new URL(r.url())
      const allow=r.method()==='GET'&&u.origin==='https://jobs.brooksource.com'
      void (allow?r.continue():r.abort()).catch(()=>{})
    })
    const source=await page.goto(meta.url,{waitUntil:'domcontentloaded',timeout:18000})
    await new Promise(resolve=>setTimeout(resolve,1200))
    const check=await page.evaluate(inspectForm,meta)
    const display=await page.evaluate(()=>({form:!!document.querySelector('form#gform_8'),button:document.querySelector('#gform_submit_button_8')?.textContent?.trim().slice(0,40),hasEmail:!!document.querySelector('#input_8_2')}))
    res.status(200).json({result,check,status:source?.status(),display})
  }catch(e){res.status(500).json({message:String(e.message).slice(0,240)})}
  finally{await browser?.close()}
}
