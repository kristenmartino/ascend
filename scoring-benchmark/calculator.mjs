// Optional read-only replay of the Scoring team's draft. No checkout, vendored
// calculator, implicit network fetch, dependency on main, or arbitrary path.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {replay,tracks} from './adapters.mjs'

export const revision='1cfb88d41681176ea1b61980958e24796cec5844'
const digest='112309816632934441176b1496781a99c7851ed8e437596b4524a087db1d55bc'
const factors=['qualification_fit','interview_likelihood','time_to_income','compensation',
  'career_alignment','location_flexibility','differentiation','networking']

export async function loadCalculator() {
  let bytes
  try {
    bytes=execFileSync('git',['--no-lazy-fetch','show',revision+':scoring/track-score.mjs'],{
      cwd:fileURLToPath(new URL('.',import.meta.url)),stdio:['ignore','pipe','pipe']
    })
  } catch {
    throw Error('Pinned #70 object unavailable. See README for the optional read-only fetch.')
  }
  if (createHash('sha256').update(bytes).digest('hex')!==digest) throw Error('Unexpected calculator bytes')
  const {rankTrack}=await import('data:text/javascript;base64,'+bytes.toString('base64'))
  return withCalculator(rankTrack)
}

function project({id,ratings,gate,claims},current) {
  const eligibility={identity:'unique',history:'clear',opening:'open',pipeline:'active',
    posting:'full',profile:'available',requirements:'clear'}
  if (gate==='incomplete') eligibility.posting='partial'
  else if (!['clear','stale','unassessed'].includes(gate)) eligibility.requirements='unresolved'
  const posting='posting-'+id
  const assessment=ratings===null || gate==='unassessed' ? null : {
    id,posting:gate==='stale' ? 'older-posting' : posting,...current,
    factors:Object.fromEntries(factors.map((key,i)=>[key,ratings[i]===null ? null : {
      rating:ratings[i],reason:'Scripted '+key+' judgment for '+id,
      sources:[posting,...claims.filter(c=>['BI','GOAL','TEST','GEO','CLASS','CHART','SHEET','NOW'].includes(c))]
    }]))
  }
  return {id,posting,eligibility,assessment}
}

export function withCalculator(rankTrack) {
  return (slate,config,source)=>{
    const result=replay(slate,config,source)
    if (config==='link') return result
    const current={evidence:'fiction-v1',preferences:'prefs-v1',rubric:'bench-v1',evaluator:config}
    const input=result.rows.map(row=>project(row,current))
    const calculated={}
    for (const t of tracks) {
      calculated[t]=rankTrack(input,t,current)
      result[t]=calculated[t].ranked.map(r=>r.id)
    }
    return {...result,calculated}
  }
}
