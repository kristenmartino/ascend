// Read only rendered, signed-in Candidate Home evidence. This observation
// stays in the worker. Neither the model nor the host needs the page text.
export function observeHistory(){
 const visible=e=>!!e.getClientRects().length&&e.checkVisibility({opacityProperty:true,visibilityProperty:true})
 const selector='tr,[role="row"],li,[role="listitem"],[data-automation-id="applicationCard"]'
 const rows=[...document.querySelectorAll(selector)].filter(e=>visible(e)&&
    !e.closest('nav,header,footer,[role="navigation"]')&&!e.parentElement.closest(selector)&&
    !e.querySelector('th,[role="columnheader"]')).map(e=>({
      text:e.innerText,links:[...e.querySelectorAll('a[href]')].filter(visible).map(a=>a.href)
    }))
 const incomplete=[...document.querySelectorAll('[aria-busy=true],button,a,[role=button],[role=tab]')].some(e=>
   visible(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&
   (e.getAttribute('aria-busy')==='true'||/^(?:next(?: page)?|load more|show more|view all applications)$/i.test((e.getAttribute('aria-label')||e.innerText).trim())||
   (e.getAttribute('role')==='tab'&&e.getAttribute('aria-selected')!=='true'&&!/\(0\)/.test(e.innerText))))
 return {text:document.body.innerText,rows,incomplete,challenge:[...document.querySelectorAll('input[type=password],iframe[src*=captcha]')].some(visible)}
}

const clean=x=>x.normalize('NFC').toLowerCase().replace(/\s+/gu,' ').trim()
const prior=/\b(?:submitted|received|under consideration|in review|under review|interviewing|withdraw\w*|declined|rejected|unsuccessful|no longer being considered|offer extended|applied|hired)\b/i
const stopped=/\b(?:loading|unable to load|something went wrong|try again|error loading|temporarily unavailable)\b/i
const resumable=/\b(?:continue (?:my |your )?application|resume application|continue applying)\b/i
export function candidateHistory({text,rows,incomplete,challenge},{mailbox,reqId,title,posting}){
 const body=clean(text),id=clean(reqId),role=clean(title)
 const hasId=(s,target=id)=>s.split(/[^a-z0-9_-]+/).includes(target)
 if(challenge||/verification code|verify your identity|verify you are human/.test(body))return 'challenge'
 if(!role||!id||!body.split(/\s+/).includes(clean(mailbox))||!body.includes('my applications'))return 'identity'
 if(incomplete||stopped.test(body))return 'incomplete'
 const status=body.slice(body.indexOf('my applications'))
 const empty=/\byou have no applications\b/.test(status)
 // Only discount other applications when a visible total accounts for
 // every row, with a distinct same-board posting and explicit identifier.
 const total=status.match(/^my applications\s*\((\d+)\)/)?.[1]
 if(total!==undefined&&Number(total)!==rows.length)return 'incomplete'
 const board=posting.split('/job/')[0]+'/job/'
 const other=row=>{
   if(!total||!status.includes(clean(row.text))||row.links.length!==1||!row.links[0].startsWith(board))return false
   const key=row.links[0].slice(board.length).match(/^[^?#]+_([a-zA-Z0-9-]+)$/)?.[1]?.toLowerCase()
   return key&&key!==id&&hasId(clean(row.text),key)&&!hasId(clean(row.text))&&!clean(row.text).includes(role)
 }
 const matched=rows.filter(({text,links})=>hasId(clean(text))||clean(text).includes(role)||links.includes(posting))
 if(!matched.length){
   if(status.includes(role)||hasId(status))return prior.test(status)?'prior':'unclear'
   if(!empty&&rows.length&&rows.every(other)&&new Set(rows.map(row=>row.links[0])).size===rows.length)return 'other'
   // A page with no matching string alone is not proof of absence.
   if(empty&&/\b(?:drafts?|in progress|submitted|withdrawn|under consideration)\b/i.test(status))return 'unclear'
   return empty&&!rows.some(r=>prior.test(r.text)||resumable.test(r.text)||/\bdraft\b/i.test(r.text)||
     r.links.some(url=>url.includes('/job/')))?'empty':'unclear'
 }
 if(matched.some(r=>prior.test(r.text)))return 'prior'
 if(matched.length!==1)return 'unclear'
 const row=matched[0],s=clean(row.text)
 let outside=status.replace(s,'')
 for(const r of rows)if(other(r))outside=outside.replace(clean(r.text),'')
 if(!status.includes(s)||outside.includes(role)||hasId(outside)||prior.test(outside))return 'unclear'
 if(s.split(role).length!==2||s.split(/[^a-z0-9_-]+/).filter(x=>x===id).length>1)return 'unclear'
 if(!s.includes(role)||!(hasId(s)||row.links.includes(posting))||
    row.links.some(link=>link.includes('/job/')&&link!==posting))return 'unclear'
 // In Progress alone can describe a submitted application. Require
 // explicit draft evidence here AND a resume action on the exact posting.
 if(/\b(?:not a draft|draft expired|expired|inactive|closed|cancelled|canceled)\b/i.test(s))return 'unclear'
 return row.text.split(/[\n\t]/).some(line=>/^draft$/i.test(line.trim()))||resumable.test(s)?'draft':'unclear'
}
