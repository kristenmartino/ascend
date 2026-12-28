import {areaPath} from './research-fit.mjs'
import {companyPage} from './company-source.mjs'
import {regionalBrand,brand,employerOrigin,publishedSite,researchPath} from './employer-site.mjs'

// Discovery only. No directory description is used as company evidence.
async function directory(params,request,provider='wikidata'){
  const app=provider==='app'
  const response=await request((provider==='article'?'https://en.wikipedia.org/w/api.php?':app?'https://itunes.apple.com/search?':'https://www.wikidata.org/w/api.php?')+new URLSearchParams(app?params:{...params,format:'json'}),{
    credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(3000),
    headers:{Accept:'application/json','User-Agent':'AscendCareer/1.0 (https://github.com/kristenmartino/ascend)'}})
  if(!response.ok||!response.body)throw Error('Directory unavailable')
  const reader=response.body.getReader()
  const decoder=new TextDecoder()
  let text='',bytes=0
  try{
    while(true){
      const {value,done}=await reader.read()
      if(done)break
      bytes+=value.length
      if(bytes>1500000)throw Error('Directory response too large')
      text+=decoder.decode(value,{stream:true})
    }
    return JSON.parse(text+decoder.decode())
  }finally{await reader.cancel().catch(()=>{})}
}
async function findSite(company,request){
  const {search=[]}=await directory({action:'wbsearchentities',language:'en',type:'item',limit:'8',search:company},request).catch(()=>({}))
  const matches=search.filter(x=>/^Q\d+$/.test(x.id)&&brand(x.label)===brand(company)&&
    /\b(?:company|corporation|organization|business|firm|bank|enterprise|provider|manufacturer|retailer|nonprofit|agency|startup|incorporated|employer)\b/i.test(x.description))
  if(!matches.length&&brand(company).length>=6){
    // Public software listings can identify a developer website. A similar
    // app name alone is insufficient. Require one matching published domain.
    const {results=[]}=await directory({term:company,country:'us',entity:'software',limit:'5'},request,'app').catch(()=>({}))
    const apps=results.filter(x=>typeof x.trackName==='string'&&brand(x.trackName.split(/ [•|–—-] |: /)[0])===brand(company))
    return publishedSite(company,apps.map(x=>x.sellerUrl))
  }
  if(matches.length!==1)return ''
  const id=matches[0].id
  const {claims}=await directory({action:'wbgetclaims',entity:id,property:'P856'},request)
  const active=claims?.P856?.filter(x=>x.rank!=='deprecated'&&!x.qualifiers?.P582&&x.mainsnak?.snaktype==='value')||[]
  if(active.length)return publishedSite(company,active.map(x=>x.mainsnak.datavalue?.value))
  // Use the directory's own article link only to locate a matching homepage.
  // Never pass reference articles, snippets or directory prose to a writer.
  const {entities}=await directory({action:'wbgetentities',ids:id,props:'sitelinks',sitefilter:'enwiki'},request)
  const title=entities?.[id]?.sitelinks?.enwiki?.title
  if(!title||brand(title)!==brand(company))return ''
  const {query}=await directory({action:'query',titles:title,prop:'extlinks',ellimit:'100'},request,'article')
  const links=Object.values(query?.pages||{}).filter(p=>p.title===title&&p.ns===0)
    .flatMap(p=>p.extlinks||[]).map(l=>l['*']).filter(link=>typeof link==='string'&&/^https:\/\/[a-z0-9.-]+\/?$/i.test(link))
  return publishedSite(company,links)
}
export async function discoverCompany(company,site='',request=fetch,read=companyPage,area=undefined){
  if(typeof company!=='string'||!/^[-\p{L}\p{N} .&,'’()+]{3,110}$/u.test(company)||brand(company).length<3||
    /\b(?:confidential|undisclosed|anonymous|unknown|test company|private employer)\b/i.test(company))return []
  const origin=employerOrigin(company,site)||await findSite(company,request)
  if(!origin)return []
  const alternate=origin.includes('://www.')?origin.replace('://www.','://'):origin.replace('://','://www.')
  const tried=new Set()
  for(const start of [origin,alternate]){
    let url=start,page
    if(tried.has(url))continue
    tried.add(url)
    try{page=await read(url)}catch(error){
      const local=/^\/en(?:-us)?\/?$/i.test(error?.homepage||'')
      // Only allow this exact published move to the independently verified
      // canonical site. The intermediate marketing host is never fetched.
      const canonical=origin===employerOrigin(company,site)&&brand(company)==='futurhealth'&&url==='https://futurhealth.com/'&&
        error?.homepage==='https://landing.fh.co/'?'https://fh.co/':''
      const next=canonical||(local?new URL(error.homepage,url).href:employerOrigin(company,error?.homepage))
      if(!next||tried.has(next)||(!canonical&&!local&&(new URL(error.homepage).href!==next||!error.homepage.startsWith('https://'))))continue
      // A single same-brand move. The reader resolves and checks every
      // address again, even for a www redirect.
      tried.add(next)
      url=next
      try{page=await read(url)}catch{continue}
    }
    const identity=name=>name.split(/\s+[|–—:-]\s+|\s*\|\s*|:\s+/).some(s=>
      brand(s)===brand(company)||brand(s.replace(/\s+\(formerly [^()]{2,65}\)$/i,''))===brand(company)||brand(s.replace(/\s+(?:pharmacy|healthcare|business|software|technology|financial|payment|data|digital)(?:\s+(?:solutions|services|systems))?$/i,''))===brand(company))
    const host=new URL(url).hostname.replace(/^www\./,'')
    const parent=regionalBrand(company)
    // A publisher can append a short service description to its name.
    // Require the listing origin and a second, explicit use in the body.
    const described=employerOrigin(company,site)===origin&&host===new URL(origin).hostname.replace(/^www\./,'')&&
      page.names?.some(n=>brand(n.replace(/ (?:[a-z-]+ ){1,3}(?:management|scheduling|staffing)$/i,''))===brand(company))&&
      page.blocks.some(t=>(' '+t.toLowerCase()+' ').includes(' use '+company.toLowerCase()+' to '))
    const named=described||page.names?.some(s=>identity(s)||s.toLowerCase().startsWith(host+' ')||
      (parent&&host.split('.')[0]===parent+'global'&&brand(s.split(' ')[0])===parent))
    const declaration=page.blocks.some(s=>{
      const start=s.match(/^(.{3,70}?) (?:is|provides|offers|helps|enables|delivers)\b/i)
      return start&&brand(start[1])===brand(company)
    })
    if(!named&&!(employerOrigin(company,site)&&declaration))continue
    const results=[{url,blocks:page.blocks,checkedOn:page.checkedOn}]
    const score=link=>{
      const path=new URL(link).pathname
      if(/-to-hire\/?$/.test(path)&&area==='sales')return 9
      if(/^\/refunds?-policy\/?$/.test(path)&&area==='billing')return 9
      // A specific workflow is more useful than a general platform tour.
      if(/^\/(?:pricing|netsuite)\/?$/.test(path))return 8
      if(/^\/partners\/.*overview\/?$/.test(path))return 7
      if(/^\/(?:products?|features)\/[a-z-]+\/?$/.test(path)&&!/overview|platform|demo/.test(path))return 4
      if(/(?:-cards|\/research|\/data|how-it-works)\/?$/.test(path))return 5
      if(/^\/(?:pricing|plans)\/?$/.test(path))return 6
      if(/^\/capabilities\/[^/]+\/(?:analytics|integration|implementation)/i.test(path))return 5
      if(/how-it-works|workflows|use-cases|features|overview/i.test(path))return 4
      if(/integration|analytics|customers|industries/i.test(path))return 3
      if(/^\/(?:solutions|products|platform)\/?$/.test(path))return 2
      return 1
    }
    const vocabulary=new Set(page.blocks.join(' ').toLowerCase().match(/[a-z]{5,}/g)||[])
    const rank=l=>Number(areaPath(area,new URL(l).pathname))*10+score(l)+Number(new URL(l).pathname.split(/[\/-]/).some(x=>x.length>5&&vocabulary.has(x)&&!['products','platform','features','solutions','industries','overview'].includes(x)))
    const links=(page.links||[]).filter(link=>link!==url&&link.startsWith(new URL(url).origin+'/')&&researchPath(link,area))
      .sort((a,b)=>rank(b)-rank(a)).slice(0,6)
    const extra=await Promise.all(links.map(async link=>{
      try{
        const {blocks,checkedOn}=await read(link)
        return {url:link,blocks,checkedOn}
      }catch{return null}
    }))
    return results.concat(extra.filter(Boolean))
  }
  return []
}
