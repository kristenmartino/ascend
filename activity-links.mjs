// Server only. Asset IDs stay out of the public JavaScript bundle.
import {canReadPostings} from './read-posting.mjs'
const artifacts={
  'critical-path':'EzG5g3oRuP7vi5YQgvHRy9','gap-analysis':'53WzR26jrhsaqBvovNjMA4',
  'inspect-adapt':'QYnRq1waW4tqzRKHHVBD7H','throughput':'GrsGQNfo6gq52VaAbfGViN',
  'blast-radius':'QbeJDU4G7k8QAM4pEM5DJw','corner-office':'N2VEiETpzMSibw2kviFcvN',
  'north-star':'1FgmjeWp3ourKLbQcoEDVA','run-rate':'KykV6ysX5EGn7ayaYZt6xy',
  'going-concern':'FA9wJXoytrZgYyirLzyhtC','switchyard':'6vcTaZy9mZqmiNs1mAkTDA',
  'dry-run-app':'1kZMmGtxwBPidFEo3Uwfea','bench-strength':'NcnNXDQ9Q86Lppapc1VSUW',
  'due-diligence':'9C4aqQE9MdSVUc8s8tY6gh',stories:'J5TiiDwLanHF9oMU1UFPJ6',playbook:'H3dLTMczqTKnGZupLMoWt4'
}
export default async function links(req,res){
  res.setHeader('Cache-Control','private, no-store')
  if(req.method!=='GET')return res.status(405).end()
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')
  if(!await canReadPostings(base,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,req.headers.authorization))
    return res.status(401).end()
  return res.status(200).json(artifacts)
}
