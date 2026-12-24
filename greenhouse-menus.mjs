// This review-only probe never receives applicant answers, PDFs or account data.
// Match the exact public question structure, including the wording and choices.
import {checkDropdowns} from './employer-questions.mjs'
export const reviewedBoard='https://job-boards.greenhouse.io/evio/jobs/4747846005'
export const reviewedQuestions='bfe48e2deaf933dc9fcca0bbe04ba35317efba09c216520458d3d3d53d85c606'
export function menuLayout(target,report){
  return target?.provider==='greenhouse' && target.url===reviewedBoard && report?.screen===true &&
    report.digest===reviewedQuestions&&!report.reason&&!report.blocked&&!report.liveTitle&&
    report.literalMultipart===false&&report.letter===false&&report.questions?.length===6
}
// The already loaded anonymous tab is discarded after this check. Once isolated,
// only a single in-memory city fixture can answer. Never forward any reads or writes.
export function localSuggestion(req,page){
  try{
    const u=new URL(req.url())
    if(req.method()!=='GET'||req.frame()!==page.mainFrame()||req.redirectChain().length||
      !['fetch','xhr'].includes(req.resourceType())||u.origin!=='https://api-geocode-earth-proxy.greenhouse.io'||
      u.pathname!=='/v1/autocomplete'||u.searchParams.get('text')!=='Orlando, FL')return null
    const properties={id:'example',gid:'example:locality:example',label:'Orlando, Florida, United States',
      name:'Orlando',layer:'locality',locality:'Orlando',region:'Florida',region_a:'FL',country:'United States',country_a:'USA',confidence:1}
    return {status:200,contentType:'application/json',headers:{'access-control-allow-origin':'https://job-boards.greenhouse.io'},
      body:JSON.stringify({type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Point',coordinates:[-81.3792,28.5383]},properties}]})}
  }catch{return null}
}
export async function verifyMenusOffline(page,target,report,seal){
  if(!menuLayout(target,report)||page.url()!==reviewedBoard)return false
  try{
    seal()
    await page.setOfflineMode(true)
    if(await page.evaluate(()=>navigator.onLine))return false
    const fields=[report.questions[0],report.questions[1],report.questions[5]]
    const sample={fields,answers:['United States +1','Orlando, FL','No']}
    return await checkDropdowns(page,sample,true)&&await checkDropdowns(page,sample)&&
      page.url()===reviewedBoard&&!await page.evaluate(()=>navigator.onLine)
  }catch{return false}
}
