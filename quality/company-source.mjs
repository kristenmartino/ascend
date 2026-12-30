// Read one public page. No redirects, cookies, script,
// secondary resources, applicant details or job text go to the publisher.
import {BlockList,isIPv4} from 'node:net'
import {resolve4} from 'node:dns/promises'
import {get} from 'node:https'
import {parse} from 'parse5'
const excluded=new BlockList()
for(const [ip,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],
  ['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],
  ['224.0.0.0',3],['168.63.129.16',32]])excluded.addSubnet(ip,bits)
const unavailable=()=>Error('Use a public HTTPS company page or enter the detail manually.')
function download(url,address){
  return new Promise((resolve,reject)=>{
    // Connect to the validated address with the original TLS identity.
    const req=get({hostname:address,servername:url.hostname,path:url.pathname,port:443,
      agent:false,signal:AbortSignal.timeout(6500),headers:{Host:url.hostname,'User-Agent':'Ascend/1.0 (public career research)',Accept:'text/html','Accept-Encoding':'identity'}},res=>{
      res.on('error',reject)
      if([301,302,307,308].includes(res.statusCode)&&url.pathname==='/'){
        // Only automatic discovery can consider a separately validated homepage.
        const err=unavailable()
        err.homepage=res.headers.location
        res.destroy();reject(err);return
      }
      if(res.statusCode!==200||!/^text\/html\b/i.test(res.headers['content-type']||'')||
        !/^(identity)?$/i.test(res.headers['content-encoding']||'')){
        res.destroy();reject(unavailable());return
      }
      let size=0
      const chunks=[]
      res.on('data',chunk=>{
        size+=chunk.length
        if(size>1500000){res.destroy();reject(unavailable());return}
        chunks.push(chunk)
      })
      res.on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')))
    })
    req.on('error',reject)
  })
}
export async function companyPage(input,resolve=resolve4,read=download){
  if(typeof input!=='string'||input.length>1000)throw unavailable()
  const u=new URL(input)
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash||
    !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname)||/\.(local|internal|localhost|home|lan)$/.test(u.hostname))throw unavailable()
  const ips=await resolve(u.hostname)
  if(!ips.length||ips.some(ip=>!isIPv4(ip)||excluded.check(ip)))throw unavailable()
  const html=await read(u,ips[0])
  return publicCompanyText(u,html)
}
// Parse a previously fetched public response without a second network read.
export function publicCompanyText(u,html){
  if(typeof html!=='string'||Buffer.byteLength(html)>1500000)throw unavailable()
  const blocks=[],names=[],links=[]
  const attribute=(node,key)=>node.attrs?.find(a=>a.name===key)?.value||''
  function metadata(n,depth){
    if(depth>80)return
    if(n.tagName==='title')names.push(n.childNodes?.[0]?.value||'')
    if(n.tagName==='meta'&&attribute(n,'property')==='og:site_name')names.push(attribute(n,'content'))
    if(n.tagName==='a'&&links.length<250){
      try{
        const x=new URL(attribute(n,'href'),u)
        if(x.origin===u.origin&&!x.username&&!x.password&&!x.search&&!x.hash&&x.pathname.length<70)links.push(x.href)
      }catch{}
    }
    for(const c of n.childNodes||[])metadata(c,depth+1)
  }
  function visit(n,depth,inBlock=false){
    if(depth>80||blocks.length>=400||/^(script|style|form|nav|footer|template|noscript|aside|svg|iframe|button)$/.test(n.tagName)||
      n.attrs?.some(a=>a.name==='hidden'||a.name==='aria-hidden'&&a.value==='true'))return ''
    if(n.nodeName==='#text')return n.value
    if(n.tagName==='br')return ' '
    const leaf=n.tagName==='div'&&n.childNodes?.every(c=>!c.tagName||/^(span|b|strong|em|br|i|a)$/.test(c.tagName))
    const block=!inBlock&&(leaf||/^(p|li|h[1-4])$/.test(n.tagName))
    const text=(n.childNodes||[]).map(c=>visit(c,depth+1,block||inBlock)).join('')
    if(block){
      const clean=text.replace(/\s+/g,' ').trim()
      if(clean.length>=35&&clean.length<=2000)blocks.push(clean)
    }
    return inBlock&&/^(p|div|li|h[1-6])$/.test(n.tagName)?' '+text+' ':inBlock?text:''
  }
  const document=parse(html)
  metadata(document,0)
  visit(document,0)
  if(!blocks.length)throw unavailable()
  return {blocks,names:names.slice(0,8),links:[...new Set(links)],checkedOn:new Date().toISOString().slice(0,10)}
}
