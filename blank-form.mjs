// Server only. A fixed public document, no browser session, HTML execution or applicant data.
import {parse} from 'parse5'
import {createHash} from 'node:crypto'
const digest=v=>createHash('sha256').update(v).digest('hex')
const destinationHash='9d360ffb1b75b6df26284ab3dca51d7887b54a3259a6844a3b4b26b522d2440d'
const formHash='bd49ad6721f3033727bc926b97691000c4ae98a9b6bf56b6d31cf46d9fb06d9e'
const attr=(n,k)=>n.attrs?.find(a=>a.name===k)?.value
const has=(n,c)=>attr(n,'class')?.split(/\s+/).includes(c)
function requireMatch(ok){if(!ok)throw Error('Cannot compare this form')}
function one(nodes){requireMatch(nodes.length===1);return nodes[0]}
const tidy=s=>s.replace(/\s+/g,' ').trim()
function text(n){
  if(n.nodeName==='#text')return n.value
  if(['style','script','svg','template','noscript'].includes(n.tagName))return ''
  return (n.childNodes||[]).map(text).join('')
}
function walk(root){
  const out=[]
  function visit(n,depth){
    requireMatch(depth<90&&out.length<12000)
    if(n.tagName)out.push(n)
    for(const c of n.childNodes||[])visit(c,depth+1)
  }
  visit(root,0)
  return out
}
// Freeze the server-rendered schema and wording, including optional fields and
// location picker backing field. Never hash hidden input values or script bytes.
export function describeBlank(html){
  const all=walk(parse(html))
  const form=one(all.filter(n=>n.tagName==='form'))
  requireMatch(attr(form,'id')==='application-form'&&!attr(form,'action'))
  const nodes=walk(form)
  const title=tidy(text(one(all.filter(n=>n.tagName==='title'))))
  const role=tidy(text(one(all.filter(n=>n.tagName==='h2'))))
  const notice=tidy(text(one(all.filter(n=>n.tagName==='p'&&tidy(text(n)).startsWith('We may use artificial intelligence')))))
  const inputs=all.filter(n=>['input','textarea','select'].includes(n.tagName)&&attr(n,'type')!=='hidden')
  requireMatch(inputs.length===15&&inputs.every(n=>nodes.includes(n)))
  requireMatch(!all.some(n=>n.tagName==='iframe'||attr(n,'contenteditable')!==undefined))
  const fields=nodes.filter(n=>has(n,'application-question'))
  requireMatch(fields.length===12)
  const questions=fields.slice(8).map(n=>{
    const parts=walk(n)
    const label=tidy(text(one(parts.filter(e=>has(e,'application-label'))))).replace(/\s*✱$/,'')
    const choices=parts.filter(e=>e.tagName==='label').map(e=>tidy(text(e)))
    return [label,choices]
  })
  const schema=nodes.map(n=>[n.tagName,(n.attrs||[])
    .filter(a=>!a.name.startsWith('data-')&&a.name!=='nonce'&&(a.name!=='value'||attr(n,'type')==='radio'))
    .map(a=>[a.name,a.value]).sort()])
  return {shape:digest(JSON.stringify([title,role,notice,tidy(text(form)),schema])),
    prompts:digest(JSON.stringify([role,questions,notice]))}
}
export async function readBlank(url,request=fetch){
  requireMatch(typeof url==='string'&&digest(url)===destinationHash)
  const res=await request(url,{method:'GET',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
    cache:'no-store',signal:AbortSignal.timeout(9000),headers:{Accept:'text/html'}})
  requireMatch(res.status===200&&res.url===url&&!res.redirected&&/^text\/html(?:;|$)/i.test(res.headers.get('content-type')||''))
  const reader=res.body.getReader(),decode=new TextDecoder('utf-8',{fatal:true})
  let bytes=0,html=''
  try{
    while(true){
      const {value,done}=await reader.read()
      if(done)break
      bytes+=value.byteLength
      requireMatch(bytes<=1500000)
      html+=decode.decode(value,{stream:true})
    }
  }finally{await reader.cancel().catch(()=>{})}
  const result=describeBlank(html+decode.decode())
  requireMatch(result.shape===formHash)
  return {prompts:result.prompts,checkedAt:Date.now()}
}
