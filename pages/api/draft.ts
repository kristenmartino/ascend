import type {NextApiRequest,NextApiResponse} from 'next'
import {handle,production} from '../../routing/service.mjs'

export const config={api:{bodyParser:{sizeLimit:'64kb'}},maxDuration:60}
export default async function draft(req:NextApiRequest,res:NextApiResponse){
  res.setHeader('Cache-Control','private, no-store')
  const [status,result]=await handle(req,production())
  res.status(Number(status)).json(result)
}
