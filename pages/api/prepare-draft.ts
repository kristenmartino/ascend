import type {NextApiRequest,NextApiResponse} from 'next'
import {preparePrivate} from '../../browser-agent/hosted.mjs'

export const config={api:{bodyParser:{sizeLimit:'2kb'}},maxDuration:300}
export default async function prepare(req:NextApiRequest,res:NextApiResponse){
 res.setHeader('Cache-Control','private, no-store')
 if(req.method!=='POST')return res.status(405).end()
 const controller=new AbortController()
 res.once('close',()=>controller.abort())
 try{
  const result=await preparePrivate({headers:req.headers,body:req.body,signal:AbortSignal.any([controller.signal,AbortSignal.timeout(285000)])})
  return res.status(200).json(result)
 }catch{return res.status(422).end()}
}
