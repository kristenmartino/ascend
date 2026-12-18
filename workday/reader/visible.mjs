// Serialized by Chrome as a one-shot, isolated-world function. Read only
// visible labels and table cells. No form values, HTML, links or page actions.
export function readVisible(host,site,requisition) {
  const path=location.pathname.replace(/^\/[a-z]{2}-[A-Z]{2}\//,'/').replace(/\/$/,'')
  const shared=/^wd\d{1,3}\.myworkdaysite\.com$/.test(host) &&
    /^recruiting\/[a-z0-9-]+\/[a-z0-9_-]+$/i.test(site)
  if (location.origin!=='https://'+host || (!shared && !/^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/.test(host)) ||
      path!=='/'+site+'/userHome') return null
  const visible=node=>node.getClientRects().length>0 && !node.closest('[hidden],[aria-hidden="true"]') &&
    node.checkVisibility({opacityProperty:true,visibilityProperty:true})
  const nodes=(root,selector)=>[...root.querySelectorAll(selector)].filter(visible)
  const label=node=>node.innerText.replace(/\s+/g,' ').trim()
  if (nodes(document,'[aria-busy="true"],[role="progressbar"],input[type="password"]').length) return null
  if (!nodes(document,'h1,h2,h3,h4,[role="heading"],[role="tab"],[data-automation-id*="application" i]')
    .some(el=>/^my applications(?: \(\d+\))?$/i.test(label(el)))) return null
  const emails=new Set()
  for (const el of nodes(document,'header,nav,[role="banner"],[role="menu"],[data-automation-id*="email" i],[data-automation-id*="account" i]')) {
    for (const email of label(el).toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/g)||[]) emails.add(email)
  }
  if (emails.size!==1) return null
  const lines=[]
  for (const table of nodes(document,'table,[role="table"],[role="grid"]')) {
    for (const row of nodes(table,'tr,[role="row"]')) {
      if (row.closest('table,[role="table"],[role="grid"]')!==table) continue
      const cells=nodes(row,'th,td,[role="columnheader"],[role="cell"],[role="gridcell"],[role="rowheader"]').map(label)
      if (cells.includes(requisition) || cells.some(cell=>/^(?:(?:job )?(?:req(?:uisition)?)(?: id| number)?|job id)$/i.test(cell))) lines.push(cells.join('\t'))
    }
    lines.push('End of table')
  }
  if (nodes(document,'p,span,[role="status"]').some(el=>/^(you have no tasks[.!]?|no (?:pending |outstanding )?tasks[.!]?|my tasks \(0\))$/i.test(label(el)))) lines.push('No tasks')
  return {email:[...emails][0],table:lines.join('\n')}
}
