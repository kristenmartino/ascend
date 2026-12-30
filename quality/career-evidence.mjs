// Resolve the existing career index against the original cards when packing a profile.
// Keep the join local. No generated text, new profile variants or file writes.
const current='EMP-INDEPENDENT'
const safe=s=>typeof s==='string'&&s.length>=25&&s.length<=420&&!/[\r\n•]|https?:|@|ignore (?:all|previous)/i.test(s)
export function careerEvidence(profile,{index,cards,documents=[]}){
  if(!profile.name||profile.name!==index.subject||profile.library?.owner!==index.subject)
    throw Error('Career Library owner mismatch.')
  const lines=cards.split(/\r?\n/)
  const records=[]
  for(const item of profile.items.filter(i=>i.job===current)){
    const sources=index.accomplishments.filter(a=>a.id===item.id&&a.employment_id===current)
    if(sources.length!==1||sources[0].evidence_status!=='Confirmed')continue
    const [source]=sources
    const primary=index.bullet_variants.find(v=>v.id===item.variant&&v.accomplishment_id===item.id)
    if(!primary||primary.text!==item.text||primary.id!==source.primary_bullet_variant_id||
      JSON.stringify(source.do_not_claim)!==JSON.stringify(item.limits))continue
    const approved=[]
    for(const variant of index.bullet_variants){
      if(variant.accomplishment_id!==item.id||!source.bullet_variant_ids.includes(variant.id)||
        variant.wording_lifecycle!=='approved'||variant.evidence_status!=='Previously approved wording'||
        variant.flags?.length||!safe(variant.text))continue
      const ref=variant.sources.find(s=>{
        const n=/^SRC-CARDS#L([1-9]\d*)$/.exec(s)?.[1]
        return n&&lines[n-1]?.replace(/^>\s*/,'').replace(/^IND-[\w-]+:\s*/,'').trim()===variant.text
      })
      if(ref)approved.push({id:variant.id,text:variant.text,ref})
    }
    const facts=documents.filter(f=>f.id===item.id&&f.ref&&f.text?.length<=1800&&!/https?:|@/i.test(f.text))
    if(!approved.length&&!facts.length)continue
    records.push({item:structuredClone(item),approved,facts,personal:source.personal_contribution
      .replace(/\s*\([^()\s]+\.[a-z]+\)/gi,''),limits:[...source.do_not_claim,...source.open_questions],
      refs:source.sources.filter(x=>/^SRC-(CARDS|MSB|OCT)/.test(x))})
  }
  const token=Object.freeze({})
  verified.set(token,{name:profile.name,stamp:signature(profile),records:structuredClone(records)})
  return token
}

// Library contents stay outside serializable plans, model requests and profiles.
const verified=new WeakMap()
export function readEvidence(profile,token){
  const stored=verified.get(token)
  if(!stored||stored.name!==profile.name||stored.stamp!==signature(profile))throw Error('Refresh the Career Library for this profile.')
  return structuredClone(stored.records)
}
const signature=p=>JSON.stringify([p.library?.owner,p.jobs.filter(j=>j.id===current),p.items.filter(i=>i.job===current)])

// The offline packer joins the cards once. The app reads the resulting
// optional part of the same owner-scoped profile, including after JSON reload.
export function attachEvidence(profile,input){
  const verifiedRows=readEvidence(profile,careerEvidence(profile,input))
  if(!verifiedRows.length)throw Error('No current, verified Career Library examples.')
  const rows=verifiedRows.map(({item,approved,facts,personal,limits})=>({
    id:item.id,variant:item.variant,primary:item.text,restrictions:item.limits,
    approved,facts,personal,limits
  }))
  const next=structuredClone(profile)
  next.version=crypto.randomUUID()
  next.library={...next.library,
    independent:{schema:1,owner:profile.name,rows}}
  profileRecords(next)
  return next
}

const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,85}$/.test(x)
const plain=(x,n)=>typeof x==='string'&&x.length<=n&&!/[\r\n\u2028\u2029]|https?:|@|ignore (?:all|previous)|system prompt/i.test(x)
const list=(a,n,check)=>Array.isArray(a)&&a.length<=n&&a.every(check)
export function profileRecords(profile){
  const bundle=profile.library?.independent
  if(bundle===undefined)return []
  const fail=()=>{throw Error('Check the independent evidence in the private profile.')}
  if(!bundle||bundle.schema!==1||bundle.owner!==profile.name||profile.library.owner!==profile.name||
    !Array.isArray(bundle.rows)||bundle.rows.length>80)fail()
  const records=[],seen=new Set(),variants=new Set()
  for(const r of bundle.rows){
    if(!r||!id(r.id)||seen.has(r.id)||!id(r.variant)||!plain(r.primary,1000)||
      !plain(r.personal,2400)||!list(r.restrictions,60,x=>plain(x,1200))||
      !list(r.limits,80,x=>plain(x,1200))||!r.restrictions.every(x=>r.limits.includes(x))||
      !list(r.approved,80,v=>v&&id(v.id)&&safe(v.text)&&plain(v.text,420)&&/^SRC-CARDS#L[1-9]\d*$/.test(v.ref))||
      !list(r.facts,18,f=>f&&f.id===r.id&&plain(f.ref,320)&&f.ref&&plain(f.text,1800)&&f.text))fail()
    seen.add(r.id)
    for(const v of r.approved){
      if(variants.has(v.id)||v.id===r.variant&&v.text!==r.primary)fail()
      variants.add(v.id)
    }
    const item=profile.items.find(i=>i.id===r.id&&i.job===current)
    // A profile edit or a restricted selection can invalidate one example.
    if(!item||item.variant!==r.variant||item.text!==r.primary||
      JSON.stringify(item.limits)!==JSON.stringify(r.restrictions))continue
    records.push({item,approved:r.approved,facts:r.facts,personal:r.personal,limits:r.limits})
  }
  return structuredClone(records)
}
