import {portal,validReq,readRows,requireCheck} from './parse.mjs'
import {readVisible} from './visible.mjs'

const byId=id=>document.getElementById(id)
const notice=byId('notice'), review=byId('review'), output=byId('output'), req=byId('req')
function clear() {
  review.hidden=true
  notice.textContent=''
  output.value=''
}
req.oninput=clear
byId('read').onclick=async()=>{
  clear()
  const requisition=req.value.trim()
  try {
    requireCheck(validReq(requisition),'Enter the original job requisition ID.')
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
    const {host,site}=portal(tab.url)
    const [{result}]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:readVisible,args:[host,site,requisition]})
    requireCheck(result?.email && result.table,'Show one signed-in email and a fully loaded My Applications table on Candidate Home.')
    const rows=readRows(result.table,requisition)
    requireCheck(rows.statuses.length===1,'No unique application found. Check both lists and the original confirmation link.')
    if (req.value.trim()!==requisition) return
    output.value=JSON.stringify({format:'ascend-workday-1',host,site,email:result.email,requisition,at:new Date().toISOString(),...rows},null,2)
    notice.textContent=rows.statuses[0]+' · '+(rows.tasksVerified?rows.tasks.length+' visible tasks':'Tasks unverified')
    review.hidden=false
  } catch (error) {
    notice.textContent=error.name==='WorkdayInputError'?error.message:'Open the employer’s Candidate Home and try again.'
  }
}
byId('copy').onclick=async()=>{
  try {
    await navigator.clipboard.writeText(output.value)
    notice.textContent='Copied. Review and save in Ascend within 15 minutes.'
  } catch {
    output.select()
    notice.textContent='Copy the selected result manually.'
  }
}
