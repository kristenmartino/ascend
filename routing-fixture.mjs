import {destination as defaultRoute} from './delivery.mjs'
import {publicPosting} from './posting.mjs'
// Test-only reconstruction of historical routes.
const normalize=s=>String(s||'').trim().toLowerCase()
const routeKey=/^[a-z0-9][a-z0-9_-]{0,79}$/
function canonicalUrl(s){
  if(typeof s!=='string'||s.length>2048)return null
  let u
  try{u=new URL(s)}catch{return null}
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||u.href!==s||publicPosting(s))return null
  return s
}
// Returns frozen routes, or null when the configuration is absent or inconsistent.
export function validRoutes(config){
  if(!Array.isArray(config)||config.length>20)return null
  const seen=new Set(),routes=[]
  for(const e of config){
    if(!e||typeof e!=='object'||!e.source||typeof e.source!=='object')return null
    const key=normalize(e.key),company=normalize(e.company),title=normalize(e.title),provider=normalize(e.provider)
    const source={provider:normalize(e.source.provider),id:normalize(e.source.id)},url=canonicalUrl(e.url)
    const number=typeof e.number==='string'?e.number.trim():''
    if(![key,provider,source.provider,source.id].every(s=>routeKey.test(s))||['lever','greenhouse'].includes(provider)||
      !company||!title||!url||!number)return null
    for(const k of ['key:'+key,'source:'+source.provider+':'+source.id,'url:'+url]){
      if(seen.has(k))return null
      seen.add(k)
    }
    routes.push(Object.freeze({key,company,title,provider,url,number,source:Object.freeze(source)}))
  }
  return Object.freeze(routes)
}
export function makeDestination(config=[]){
  const routes=validRoutes(config)||[]
  return function destination(job){
    const src=publicPosting(job?.url)
    const req=normalize(job?.reqId)
    const entry=routes.find(e=>src?e.source.provider===src.provider&&e.source.id===normalize(src.id):e.url===job?.url)
    if(entry&&normalize(job.company)===entry.company&&normalize(job.title)===entry.title&&
      (src?[entry.key,entry.source.id,''].includes(req):req===entry.key))
      return {url:entry.url,provider:entry.provider,number:entry.number}
    return defaultRoute(job)
  }
}
