import type {NextApiRequest,NextApiResponse} from 'next'

// Tombstone for old clients. No sender, legacy release RPC, or queued fallback.
// Receipt synchronization remains paused.
export default function handler(req:NextApiRequest,res:NextApiResponse){
  res.setHeader('Cache-Control','private, no-store')
  if(req.method!=='POST')return res.status(405).end()
  return res.status(423).json({error:'This route is closed. Refresh Ascend and review the current application.'})
}
