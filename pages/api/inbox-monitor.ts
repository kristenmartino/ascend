import type {NextApiRequest,NextApiResponse} from 'next'
import {scheduled,monitor} from '../../mail/monitor.mjs'
import {viewerParent} from '../../viewer-state.mjs'
export const config={api:{bodyParser:false},maxDuration:60}
export default async function check(req:NextApiRequest,res:NextApiResponse){
  res.setHeader('Cache-Control','private, no-store')
  const env=process.env
  if(env.VERCEL_ENV!=='production'||env.ASCEND_APPLICATION_ORIGIN!==viewerParent||
     !scheduled(req.method,req.headers.authorization,env.CRON_SECRET))return res.status(403).end()
  try{
    if(!env.ASCEND_OUTLOOK_CONFIG||!env.ASCEND_OUTLOOK_ID)throw Error()
    const state=await monitor({...JSON.parse(env.ASCEND_OUTLOOK_CONFIG),clientId:env.ASCEND_OUTLOOK_ID})
    console.info('inbox-monitor',state)
    return res.status(state.startsWith('failed')?503:204).end()
  }catch{
    console.warn('inbox-monitor unavailable')
    return res.status(503).end()
  }
}
