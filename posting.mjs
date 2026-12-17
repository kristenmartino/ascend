// Normalize only recognized public job URLs. A pasted host, path, query string
// or redirect is never forwarded verbatim to a remote service.
const uuid='[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}'
const routes=[
  ['greenhouse',['boards.greenhouse.io','job-boards.greenhouse.io','job-boards.eu.greenhouse.io'],/^\/([a-z0-9_-]+)\/jobs\/(\d+)$/i],
  ['lever',['jobs.lever.co','jobs.eu.lever.co'],new RegExp('^/([a-z0-9_-]+)/('+uuid+')(?:/apply)?$','i')],
  ['ashby',['jobs.ashbyhq.com'],new RegExp('^/([a-z0-9_-]+)/('+uuid+')(?:/application)?$','i')],
  ['builtin',['builtin.com','www.builtin.com'],/^\/job\/(?:[a-z0-9_-]+\/){1,2}(\d+)$/i],
  ['linkedin',['www.linkedin.com','linkedin.com'],/^\/jobs\/view\/(?:[a-z0-9_-]+-)?(\d+)$/i],
  ['dice',['www.dice.com','dice.com'],new RegExp('^/job-detail/('+uuid+')$','i')],
  ['nextera',['jobs.nexteraenergy.com'],/^\/job\/[a-z0-9_-]+\/(\d+)$/i],
  ['jobvite',['jobs.jobvite.com'],/^\/(?:careers\/)?([a-z0-9_-]+)\/job\/([a-z0-9_-]+)$/i],
  ['experis',['www.experis.com'],/^\/en\/job\/(\d+)\/[a-z0-9_-]+$/i],
  ['terac',['terac.com'],/^\/opportunities\/([a-z0-9_-]+)$/i],
  ['roberthalf',['www.roberthalf.com'],/^\/us\/en\/job\/[a-z0-9_-]+\/[a-z0-9_-]+\/([a-z0-9_-]+)$/i],
  ['apex',['www.apexsystems.com'],/^\/job\/(\d+)_usa\/[a-z0-9_-]+$/i],
  ['mercor',['work.mercor.com'],/^\/jobs\/(list_[a-z0-9_-]+)\/[a-z0-9_-]+$/i]
]
export function publicPosting(link){
  if(typeof link!=='string'||link.length>2048||/[\\\s]/.test(link))return null
  let u
  try{u=new URL(link)}catch{return null}
  if(u.protocol!=='https:'||u.username||u.password||u.port)return null
  for(const [provider,hosts,pattern] of routes){
    if(!hosts.includes(u.hostname))continue
    const path=u.pathname.replace(/\/$/,'')
    const parts=pattern.exec(path)
    if(!parts)continue
    const id=parts.at(-1)
    const host=({dice:'www.dice.com',builtin:'builtin.com',linkedin:'www.linkedin.com'})[provider]||u.hostname
    let url='https://'+host+path, target=url
    if(provider==='greenhouse'){
      const api=host.includes('.eu.')?'boards-api.eu.greenhouse.io':'boards-api.greenhouse.io'
      target='https://'+api+'/v1/boards/'+parts[1]+'/jobs/'+id
    }else if(provider==='ashby'){
      target=url=url.replace(/\/application$/i,'')
    }else if(provider==='lever'){
      url=url.replace(/\/apply$/i,'')
      const api=host==='jobs.eu.lever.co'?'api.eu.lever.co':'api.lever.co'
      target='https://'+api+'/v0/postings/'+parts[1]+'/'+id+'?mode=json'
    }
    return {provider,url,target,id,host}
  }
  return null
}
export function descriptionKind(job){
  const text=String(job.description||'').trim()
  if(!text)return 'empty'
  if(/^source summary\b/i.test(text)||job.descriptionKind==='summary')return 'summary'
  if(job.descriptionKind==='full')return 'full'
  return text.length<180?'short':'unknown'
}
export const summaryWarning='Only a summary is available. Review the original posting before approval.'
const clean=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\bsr\.?\b/g,'senior').replace(/\bjr\.?\b/g,'junior').replace(/[^a-z0-9]+/g,' ').trim()
const title=s=>clean(String(s).replace(/\s*\([^()]*\bremote\b[^()]*\)\s*$/i,''))
const company=s=>clean(s).replace(/\b(?:llc|inc|limited|ltd|corp|co|corporation)\b/g,'').replaceAll(' ','')
export function fitsJob(job,result){
  const src=publicPosting(job.url)
  if(!src||result?.url!==src.url||!result.title||!result.company||!job.title||!job.company||typeof result.description!=='string')return false
  const a=company(job.company),b=company(result.company)
  const found=src.provider==='apex'&&String(job.reqId)===src.id?result.title.replace(/^\(MS\)\s*/i,''):result.title
  return !!a&&!!b&&title(job.title)===title(found)&&(a===b||src.provider==='dice'&&b===a+'technologystaffing')
}
export function capturePosting(job,result){
  if(!fitsJob(job,result)||result.description.trim().length<450||/^source summary\b/i.test(result.description.trim()))throw Error('The source returned a different role or employer. Check the link and paste the correct posting.')
  if(!['summary','short','empty'].includes(descriptionKind(job)))throw Error('The description has changed. Your edits were kept.')
  return {...job,description:result.description,descriptionKind:'full',sourceSummary:job.description||job.sourceSummary||'',
    postingInfo:{kind:'retrieved',url:result.url,checkedAt:result.checkedAt,validThrough:result.validThrough||null}}
}

export function pastePosting(job,text){
  const description=text.trim()
  if(description.length<180||description.length>80000||/^source summary\b/i.test(description)||/(?:\.\.\.|…)\s*$/.test(description)||description===job.description.trim())
    throw Error('Paste the complete posting, including the duties and qualifications (180–80,000 characters).')
  return {...job,description,descriptionKind:'full',sourceSummary:job.sourceSummary||job.description||'',
    postingInfo:{kind:'pasted'}}
}
