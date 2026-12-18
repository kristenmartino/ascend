import type {NextApiRequest,NextApiResponse} from 'next'
import {handle,production} from '../../routing/service.mjs'

export const config={api:{bodyParser:{sizeLimit:'64kb'}},maxDuration:230}
export default async function draft(req:NextApiRequest,res:NextApiResponse){
  res.setHeader('Cache-Control','private, no-store')
  const controller=new AbortController()
  res.once('close',()=>controller.abort())
  const [status,result]=await handle({method:req.method,body:req.body,headers:req.headers,signal:controller.signal},production())
  res.status(Number(status)).json(result)
}
