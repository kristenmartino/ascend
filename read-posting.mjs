import {publishedSite,listingSite} from './quality/employer-site.mjs'
import {parse,parseFragment} from 'parse5'
import {publicPosting} from './posting.mjs'

const blocked=new Set(['script','style','template','svg','iframe','noscript','form','button'])
const blocks=new Set('li br p div ol ul section article h1 h2 h3 h4 h5 h6 tr dt dd hr'.split(' '))
const attr=(el,name)=>el.attrs?.find(a=>a.name===name)?.value
const all=root=>{
  const stack=[root],nodes=[]
  while(stack.length){
    const n=stack.pop()
    if(n.tagName)nodes.push(n)
    for(let i=(n.childNodes||[]).length-1;i>=0;i--)stack.push(n.childNodes[i])
  }
  return nodes
}
function plain(node){
  const out=[]
  function visit(n,depth){
    if(depth>100)throw Error('structure')
    if(n.nodeName==='#text'){out.push(n.value);return}
    if(blocked.has(n.tagName)||attr(n,'hidden')!=null||attr(n,'aria-hidden')==='true')return
    if(blocks.has(n.tagName))out.push('\n')
    if(n.tagName==='li')out.push('• ')
    for(const c of n.childNodes||[])visit(c,depth+1)
    if(blocks.has(n.tagName))out.push('\n')
  }
  visit(node,0)
  return out.join('').replace(/\u00a0/g,' ').replace(/[\u200b\u200e\u200f\ufeff]/g,'').replace(/[^\S\n]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim()
}
function fromHtml(s){
  if(typeof s!=='string')return ''
  if(/&lt;\/?(?:p|div|li|br|ul|span|strong|h[1-6])(?:&gt;|\s|\/)/i.test(s))s=plain(parseFragment(s))
  return plain(parseFragment(s))
}
function structured(nodes){
  const jobs=[]
  function collect(x,depth=0){
    if(!x||typeof x!=='object'||depth>12)return
    if(Array.isArray(x)){for(const v of x)collect(v,depth+1);return}
    if([x['@type']].flat().includes('JobPosting')){jobs.push(x);return}
    collect(x['@graph'],depth+1);collect(x.mainEntity,depth+1)
  }
  for(const script of nodes.filter(x=>x.tagName==='script'&&attr(x,'type')?.toLowerCase()==='application/ld+json')){
    try{collect(JSON.parse(script.childNodes[0]?.value||''))}catch{}
  }
  if(jobs.length!==1)throw Error('no single posting')
  return jobs[0]
}
const label=value=>typeof value==='string'&&value.length<=300&&!/[<>\u0000-\u001f]/.test(value)?value.trim():''
const many=value=>Array.isArray(value)?value:[value]
function structuredLocation(post){
  const remote=many(post.jobLocationType).includes('TELECOMMUTE')
  const places=many(post.jobLocation).slice(0,8).map(place=>{
    const address=place?.address
    return [address?.addressLocality,address?.addressRegion,address?.addressCountry?.name??address?.addressCountry]
      .map(label).filter(Boolean).join(', ')||label(address)||label(place?.name)
  })
  if(remote)places.unshift('Remote',...many(post.applicantLocationRequirements).slice(0,8).map(region=>label(region?.name)))
  return [...new Set(places.filter(Boolean))].join(' · ')
}
// Never infer currency, frequency or an annual salary from a bare number.
function salary(currency,unit,low,high){
  const period=label(unit).toLowerCase()
  const valid=n=>/^[0-9]{1,9}(?:\.\d{1,2})?$/.test(String(n))&&Number(n)>0
  if(currency!=='USD'||!['hour','day','week','month','year'].includes(period)||
    !valid(low)||!valid(high)||Number(low)>Number(high))return ''
  const amount=n=>'$'+Number(n).toLocaleString('en-US')
  return [...new Set([amount(low),amount(high)])].join('–')+'/'+period
}
function checkStructuredIdentity(src,post,nodes){
  const urls=[post.url]
  // A board's posting ID and an employer's requisition number can differ.
  // Require positive evidence for the public URL on these multi-employer sites.
  const board=['builtin','linkedin','ashby'].includes(src.provider)
  if(board)for(const n of nodes){
    if(n.tagName==='link'&&attr(n,'rel')==='canonical')urls.push(attr(n,'href'))
  }
  const links=urls.filter(Boolean)
  for(const url of links){
    const ref=publicPosting(url)
    if(ref?.provider!==src.provider||ref.id!==src.id||src.provider==='ashby'&&ref.url!==src.url)throw Error('different url')
  }
  if(board&&!links.length&&String(post.identifier?.value)!==src.id)throw Error('unverified job')
}
function readPage(src,raw){
  const nodes=all(parse(raw))
  const by=(k,v)=>nodes.find(n=>attr(n,k)?.split(/\s+/).includes(v))
  if(src.provider==='nextera'){
    const scope=nodes.find(n=>/schema\.org\/JobPosting$/i.test(attr(n,'itemtype')||''))
    if(!scope)throw Error('missing description')
    const prop=name=>all(scope).find(n=>attr(n,'itemprop')===name)
    // Some pages close the schema span before the qualifications list.
    const description=plain(by('class','job')||prop('description'))
    if(!/required qualifications/i.test(description))throw Error('missing requirements')
    return {title:plain(prop('title')),description,company:'NextEra Energy',validThrough:attr(prop('validThrough')||{},'content')}
  }
  if(src.provider==='jobvite'){
    const title=plain(by('class','jv-header'))
    const company=plain(nodes.find(n=>n.tagName==='title')).split(/ Careers\s*[-–]/i)[0]
    if(!nodes.some(n=>attr(n,'href')?.endsWith('/job/'+src.id+'/apply')))throw Error('missing job')
    return {title,company,description:plain(by('class','jv-job-detail-description'))}
  }
  if(src.provider==='apex'){
    const description=plain(by('class','job-details__description'))
    if(!description.includes('Job#: '+src.id))throw Error('different job')
    return {title:plain(by('class','job-details__header-title')),company:attr(by('property','og:site_name')||{},'content'),description,reqId:src.id}
  }
  const post=structured(nodes)
  if(src.provider==='roberthalf'){
    const part=name=>fromHtml(plain(by('data-testid','job-details-'+name)))
    const requirements=part('requirements')
    if(!requirements)throw Error('missing requirements')
    post.description=part('description')
    post.qualifications=requirements
  }
  if(src.provider==='dice'&&String(post.identifier?.value)!==src.id)throw Error('different id')
  checkStructuredIdentity(src,post,nodes)
  if(['terac','experis'].includes(src.provider)&&post.identifier?.value&&String(post.identifier.value)!==src.id)throw Error('different id')
  const base=post.baseSalary,amount=base?.value
  return {title:fromHtml(post.title),company:post.hiringOrganization?.name||({experis:'Experis',apex:'Apex Systems'}[src.provider]),
    links:[...many(post.hiringOrganization?.sameAs),post.hiringOrganization?.url,
      ...all(parseFragment(String(post.description||''))).filter(n=>n.tagName==='a').map(n=>attr(n,'href'))],
    location:structuredLocation(post),reqId:post.identifier?.value,
    pay:salary(base?.currency,amount?.unitText,amount?.minValue??amount?.value,amount?.maxValue??amount?.value),
    description:[post.description,post.responsibilities,post.qualifications].map(fromHtml).filter(Boolean).join('\n\n'),validThrough:post.validThrough}
}
export function parsePosting(src,raw,now=new Date()){
  let data
  if(['greenhouse','lever'].includes(src.provider)){
    const j=JSON.parse(raw)
    if(String(j.id)!==src.id)throw Error('different id')
    if(src.provider==='greenhouse'){
      data={company:j.company_name,title:j.title,description:fromHtml(j.content),validThrough:j.application_deadline,
        location:j.location?.name,reqId:j.requisition_id}
    }else{
      if(publicPosting(j.hostedUrl)?.url!==src.url)throw Error('different job')
      // An explicit application link is corroborating evidence only.
      // Never follow a provider-supplied destination or forward its query.
      if(Object.hasOwn(j,'applyUrl')&&(publicPosting(j.applyUrl)?.url!==src.url||
         !/\/apply\/?$/.test(new URL(j.applyUrl).pathname)))throw Error('different job')
      const lead=fromHtml(j.description)||j.descriptionPlain
      const details=(j.lists||[]).map(l=>[fromHtml(l.text),fromHtml(l.content)].filter(Boolean).join('\n'))
      const range=j.salaryRange
      const mode=['remote','hybrid','on-site'].includes(j.workplaceType)?j.workplaceType:''
      const location=label(j.categories?.location)
      data={company:src.url.split('/')[3],title:j.text,description:[lead,...details,fromHtml(j.salaryDescription),fromHtml(j.additional)].filter(Boolean).join('\n\n'),
        location:[location,!location.toLowerCase().includes(mode)&&mode].filter(Boolean).join(' · '),
        pay:salary(range?.currency,range?.interval,range?.min,range?.max)}
    }
    const markup=String(j.content||j.description||'')
    const anchors=all(parseFragment(/&lt;a\s/i.test(markup)?plain(parseFragment(markup)):markup))
    data.links=anchors.filter(x=>x.tagName==='a').map(x=>attr(x,'href'))
  }else data=readPage(src,raw)
  if(typeof data.title!=='string'||!data.title.trim()||!data.company||typeof data.company!=='string'||data.title.length>400||data.company.length>260)throw Error('missing role')
  const text=data.description.trim()
  if(text.length<450||text.length>80000||/\0|(?:\.\.\.|…)\s*$|(?:position|job|posting) (?:has been filled|is no longer available|has expired)|enable javascript to continue|access denied|verify you are human/i.test(text))throw Error('incomplete')
  const expires=String(data.validThrough||'').replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/,'$1-$2-$3T$4:$5:$6Z')
  if(expires&&(!Number.isFinite(Date.parse(expires))||Date.parse(expires)<now.getTime()))throw Error('expired')
  const location=label(data.location)
  const reqId=Number.isSafeInteger(data.reqId)?String(data.reqId):label(data.reqId)
  const site=publishedSite(data.company,[...(data.links||[]),src.url,...(text.match(/https?:\/\/[^\s<>"]+/gi)||[])])
  return {...(site?{employerSite:site}:{}),url:src.url,title:data.title.trim(),company:data.company.trim(),description:text,checkedAt:now.toISOString(),validThrough:expires||null,
    ...(location&&{location}),...(data.pay&&{pay:data.pay}),...(reqId&&{reqId})}
}
export async function loadPosting(link,request=fetch,{research=false}={}){
  const src=publicPosting(link)
  if(!src)throw Error('unsupported')
  const options={cache:'no-store',redirect:'manual',credentials:'omit',signal:AbortSignal.timeout(10500),
    headers:{Accept:'application/json, text/html;q=0.9'}}
  const result=parsePosting(src,await postingText(src,request,options))
  // Some boards publish employer links only in the listing header or footer.
  if(research&&['greenhouse','lever'].includes(src.provider)&&!result.employerSite){
    try{
      const html=await postingText({...src,target:src.url},request,{...options,signal:AbortSignal.timeout(3000)})
      const links=all(parse(html)).filter(n=>n.tagName==='a')
      const site=publishedSite(result.company,links.map(a=>attr(a,'href')))||listingSite(result.company,result.description)
      if(site)result.employerSite=site
    }catch{} // Optional metadata must not discard a usable posting.
  }
  return result
}
async function postingText(src,request,options){
  let res=await request(src.target,options)
  if([301,302,307,308].includes(res.status)&&src.provider==='apex'){
    const next=publicPosting(res.headers.get('location'))
    await res.body?.cancel()
    if(!next||next.host!==src.host||next.id!==src.id)throw Error('redirect')
    res=await request(next.target,options)
  }
  if(!res.ok||!res.body||!/(application\/json|text\/html)/i.test(res.headers.get('content-type')||''))throw Error('unavailable')
  const reader=res.body.getReader(),decoder=new TextDecoder()
  let total=0,raw=''
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      total+=value.byteLength
      if(total>2500000)throw Error('size')
      raw+=decoder.decode(value,{stream:true})
    }
  }finally{await reader.cancel().catch(()=>{})}
  return raw+decoder.decode()
}

// The members table exposes only the signed-in member's own row. Never use
// this request's headers when reading the public job source.
export async function canReadPostings(base,key,authorization,request=fetch){
  if(!base||!key||!/^Bearer [A-Za-z0-9_.-]+$/.test(authorization||''))return false
  try{
    const res=await request(base+'/rest/v1/members?select=id&limit=1',{
      headers:{apikey:key,Authorization:authorization},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5500)
    })
    return res.ok&&Boolean((await res.json())[0]?.id)
  }catch{return false}
}
