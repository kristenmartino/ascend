import type {NextApiRequest,NextApiResponse} from 'next'
import {service,callback} from '../../mail/service.mjs'
import {diagnostics} from '../../mail/issues.mjs'
import {viewerParent} from '../../viewer-state.mjs'

export const config={api:{bodyParser:{sizeLimit:'24kb'}},maxDuration:60}
export default async function outlook(req:NextApiRequest,res:NextApiResponse){
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'")
  res.setHeader('X-Content-Type-Options','nosniff')
  if(req.method!=='POST')return res.status(405).end()
  if(process.env.VERCEL_ENV!=='production'||process.env.ASCEND_APPLICATION_ORIGIN!==viewerParent||
    req.headers.host!==new URL(viewerParent).host||!process.env.ASCEND_OUTLOOK_CONFIG||
    !process.env.ASCEND_OUTLOOK_ID)return res.status(503).json({error:'unavailable'})
  const {trace,result:report}=diagnostics()
  const checking=req.body?.action==='check'
  try{
    const connection={...JSON.parse(process.env.ASCEND_OUTLOOK_CONFIG),
      clientId:process.env.ASCEND_OUTLOOK_ID,redirectUri:callback}
    const result=await service(req,connection,{trace})
    if(checking)console.info('outlook-check',report(undefined).summary)
    if(result.cookie)res.setHeader('Set-Cookie',result.cookie)
    if(result.finished)return res.status(200).send('Outlook connected. Return to the Ascend archive and choose Check email.')
    return res.status(200).json(result.data)
  }catch(error){
    const failure=report(error)
    if(checking)console.warn('outlook-check',failure.summary)
    if(req.headers['content-type']?.startsWith('application/x-www-form-urlencoded'))
      return res.status(403).send('Outlook was not connected. Return to the Ascend archive and start again.')
    return res.status(checking&&failure.issue!=='session'?503:403).json({error:checking?failure.issue:'unavailable'})
  }
}
