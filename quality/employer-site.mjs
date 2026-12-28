// Use a published employer link. Never turn a company name into a guessed domain.
export const brand=s=>String(s||'').normalize('NFKC').toLowerCase()
  .replace(/[,. ]+(?:incorporated|inc|corp|corporation|limited|ltd|llc|plc|company|co)\.?$/i,'')
  .replace(/[^a-z0-9]/g,'')
// A regional unit can link to a global parent. Require both a declared
// geographical suffix and the same brand on the published site.
export function regionalBrand(company){
  const match=String(company).match(/^([a-z][a-z -]{2,40}) (?:North America|Europe|Asia Pacific|United States|Canada|Australia)$/i)
  return match?brand(match[1]):''
}
export function employerOrigin(company,link){
  const key=brand(company)
  if(key.length<3||typeof link!=='string'||link.length>1000)return ''
  try{
    const u=new URL(link)
    if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port)return ''
    // The supported Apex board still publishes its rebranded agency under
    // the original domain. Require the new name on the homepage as usual.
    if(key==='everforthapex'&&u.hostname==='www.apexsystems.com'&&u.protocol==='https:')return 'https://www.apexsystems.com/'
    // The employer's published recruitment domain redirects to this
    // verified short domain. Never infer an alias from a company's initials.
    if(key==='futurhealth'&&u.origin==='https://fh.co')return 'https://fh.co/'
    const host=u.hostname.replace(/^info\./,'')
    const parts=host.replace(/^(?:www|about)\./,'').split('.')
    const regional=regionalBrand(company)
    const domain=parts[0].replaceAll('-','')
    if(!/^[a-z0-9-]+$/.test(parts[0])||(domain!==key&&!(regional&&domain===regional+'global'))||
      !/^(?:[a-z]{2,}|(?:co|com|org|net)\.[a-z]{2})$/.test(parts.slice(1).join('.')))return ''
    return 'https://'+host+'/'
  }catch{return ''}
}
// Only extract the domain of a web or contact address in a retrieved
// public listing. Never send an email address or infer a domain from a name.
export function listingSite(company,text){
  const domains=Array.from(text.matchAll(/(?:\bwww\.|@)([a-z0-9-]+(?:\.[a-z]+){1,2})(?![\w-]|\.[a-z0-9-])/gi),m=>'https://'+(m[0].startsWith('@')?'':'www.')+m[1]+'/')
  const exact=domains.filter(url=>brand(new URL(url).hostname.replace(/^www\./,'').split('.')[0])===brand(company))
  return publishedSite(company,exact)
}
export function publishedSite(company,links){
  const sites=links.map(x=>employerOrigin(company,x)).filter(Boolean)
  const domains=new Set(sites.map(s=>s.replace('://www.', '://')))
  return domains.size===1?sites[0]:''
}

// Public product information only. Keep contact, user and application paths out.
// Public terms are eligible only for a billing or compensation role.
export const termsPath=url=>/^https:\/\/[a-z0-9.-]+\/(?:terms|policies\/subscription-terms)\/?$/i.test(url)
export function researchPath(url,area){
  if(termsPath(url))return area==='billing'||area==='commissions'
  return /^https:\/\/[a-z0-9.-]+\/(?:en(?:-us)?\/)?(?:(?:about(?:-[a-z]{2,12})?(?:\.html)?|what-we-do|how-it-works|refunds?-policy|[a-z][a-z-]{2,31}\/[a-z][a-z-]{1,23}-to-hire|pricing(?:\/(?:premium|ultimate|licensing-faq))?|plans|en|netsuite)|(?:[a-z-]{3,26}-cards|partners|technology-transformation|technology-business-solutions|research|data|features|use-cases|industries|capabilities|products?|solutions|outcomes|for-businesses|platform)(?:\/[a-z][a-z-]{1,54}){0,2})?\/?$/i.test(url)&&
    !/\/(?:contact|apply|login|account|payment|demo|subscribe|register|careers?|signup|logout)(?:\/|$)/i.test(url)
}
