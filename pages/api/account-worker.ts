import type {NextApiRequest,NextApiResponse} from 'next'
import {scheduled} from '../../mail/monitor.mjs'
import {scheduledAccount} from '../../accounts/worker.mjs'
import {viewerParent} from '../../viewer-state.mjs'
export const config={api:{bodyParser:false},maxDuration:150}
export default async function check(req:NextApiRequest,res:NextApiResponse){
  res.setHeader('Cache-Control','private, no-store')
  const env=process.env
  if(env.VERCEL_ENV!=='production'||env.ASCEND_APPLICATION_ORIGIN!==viewerParent||
     !scheduled(req.method,req.headers.authorization,env.CRON_SECRET))return res.status(403).end()
  try{
    if(!env.ASCEND_OUTLOOK_CONFIG||!env.ASCEND_OUTLOOK_ID||!env.ASCEND_TASK_PASSWORD)throw Error()
    const state=await scheduledAccount({...JSON.parse(env.ASCEND_OUTLOOK_CONFIG),clientId:env.ASCEND_OUTLOOK_ID},env.ASCEND_TASK_PASSWORD)
    console.info('account-worker',state)
    return res.status(204).end()
  }catch{
    console.warn('account-worker unavailable')
    return res.status(503).end()
  }
}
