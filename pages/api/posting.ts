import {validArea} from '../../quality/research-fit.mjs'
import {discoverCompany} from '../../quality/discover-company.mjs'
import {companyPage} from '../../quality/company-source.mjs'
import type {NextApiRequest,NextApiResponse} from 'next'
import {readBlank} from '../../blank-form.mjs'
import {publicPosting} from '../../posting.mjs'
import {loadPosting,canReadPostings} from '../../read-posting.mjs'

export const config={api:{bodyParser:{sizeLimit:'4kb'}}}

export default async function handler(req:NextApiRequest,res:NextApiResponse){
  res.setHeader('Cache-Control','private, no-store')
  if(req.method!=='POST'){
    res.setHeader('Allow','POST')
    return res.status(405).end()
  }
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if(!await canReadPostings(base,key,req.headers.authorization))return res.status(401).end()
  if(req.body?.kind==='employer'){
    if(req.headers['sec-fetch-site']!=='same-origin'||!req.headers['content-type']?.startsWith('application/json')||
      (req.body.area!==undefined&&!validArea(req.body.area))||
      Object.keys(req.body).sort().join(',')!==(req.body.area?'area,company,kind,url':'company,kind,url')||typeof req.body.url!=='string'||typeof req.body.company!=='string')
      return res.status(400).end()
    try{return res.status(200).json(await discoverCompany(req.body.company,req.body.url,fetch,undefined,req.body.area))}
    catch{return res.status(422).end()}
  }
  if(req.body?.kind==='blank-form'||req.body?.kind==='company-page'){
    if(req.headers['sec-fetch-site']!=='same-origin'||!req.headers['content-type']?.startsWith('application/json')||
      Object.keys(req.body).sort().join(',')!=='kind,url')return res.status(400).end()
    try{return res.status(200).json(await (req.body.kind==='company-page'?companyPage:readBlank)(req.body.url))}
    catch{return res.status(422).end()}
  }
  const src=publicPosting(req.body?.url)
  if(!src)return res.status(400).end()
  try{
    const posting=await loadPosting(src.url,fetch,{research:true})
    return res.status(200).json(posting)
  }catch{
    return res.status(422).end()
  }
}
