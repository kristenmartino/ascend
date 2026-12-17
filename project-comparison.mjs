// Pair only concepts present in both the actual posting and an example.
// Also used when the local model cannot produce a complete, grounded ranking.
const signals=[
  ['payments',/\bpayments?\b/i,6],['prioritization',/\b(?:prioritiz\w*|backlog)\b/i,4],
  ['user stories and acceptance criteria',/user stories|acceptance criteria/i,4],
  ['feedback',/\bfeedback\b/i,4],['customer discovery',/customer discovery|customer interviews|user research/i,4],
  ['financial analysis',/\bfinancial (?:analysis|modeling|modelling)\b/i,3],['reconciliation',/reconcil\w*/i,4],
  ['testing',/\btest(?:s|ing|ed)?\b/i,2],['quality',/\bquality\b/i,1],
  ['revenue',/\brevenue\b/i,3],['integration',/integrat\w*/i,3],
  ['forecasting',/forecast\w*/i,4],['analytics',/analytics|analytical/i,2],
  ['pricing',/pricing/i,3],['AI',/\bAI\b|artificial intelligence/i,2],
  ['SQL',/\bSQL\b/i,4],['APIs',/\bAPIs?\b/i,3],['Power BI',/Power BI/i,4]
]
const norm=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
function label(text){
  return text.match(/\b(?:[Mm]aintain|[Cc]hanges to|[Bb]uilt|[Cc]reated|[Dd]eveloped) ((?!AI\b|BI\b|SQL\b)[A-Z][\w-]+)\b/)?.[1]||
    text.match(/^([^:]{2,52}?)(?::| — )/)?.[1]||text.split(/\s+/).slice(0,7).join(' ')
}
function portfolioItem(p,item){
  return item.job==='EMP-INDEPENDENT'||p.jobs?.some(j=>j.id===item.job&&/independent|portfolio/i.test(j.name))
}
export function candidates(rows,p,job){
  const pool=new Map()
  const current=rows.filter(r=>r.section==='project')
  function add(text,selected,limits=[]){
    text=text.replace(/^[•▪◦*-]\s+/,'')
    const name=label(text),key=norm(name)
    if(!key)return
    const prior=pool.get(key)
    if(prior?.selected&&!selected)return
    if(prior&&selected&&norm(text)===norm(prior.text)){prior.limits=limits;return}
    const matches=signals.filter(([,re])=>re.test(text)&&re.test(job.description||''))
    const score=matches.reduce((n,[,re,w])=>n+w*(re.test(job.title)?2:1),0)*(limits?.includes('Course project')?0.6:1)
    if(prior&&prior.score>=score&&prior.selected===selected)return
    pool.set(key,{name,text,selected,limits,score,matches:matches.map(([name])=>name)})
  }
  for(const r of current)add(r.text,true)
  for(const item of p?.items||[]){
    const selected=rows.some(r=>r.field==='resume'&&norm(r.text)===norm(item.text))
    if(portfolioItem(p,item))
      add(item.text,selected,item.limits)
  }
  for(const item of p?.learning?.projects||[])if(item.projectStatus==='Passed')
    if(!current.some(r=>norm(r.text).includes(norm(item.name))))add(item.name+': '+item.text,false,['Course project'])
  const sorted=[...pool.values()].sort((a,b)=>b.score-a.score)
  const options=sorted.filter(x=>!x.selected).slice(0,3)
  return sorted.filter(x=>x.selected||options.includes(x)).map((x,i)=>({...x,id:'P'+(i+1)}))
}
const str={type:'string'}
export const rankSchema={type:'object',properties:{ranking:{type:'array',items:{type:'object',
  properties:{id:str,requirement:str,evidence:str},required:['id','requirement','evidence'],additionalProperties:false}}},
  required:['ranking'],additionalProperties:false}
// Preserve the introduction and footer, then favor requirements shared with
// the candidate projects. Keep excerpts verbatim for quote verification.
export function excerpts(posting,items){
  if(posting.length<=3400)return posting
  const relevant=signals.filter(([key])=>items.some(x=>x.matches.includes(key)))
  const parts=[...new Set(posting.split(/\n+|(?<=[.!?])\s+/).flatMap(x=>x.match(/.{1,480}/gu)||[]))]
  const score=x=>relevant.reduce((n,[,re,w])=>n+(re.test(x)?w:0),0)
  const keep=new Set([parts[0],parts.at(-1)])
  let remaining=2400
  for(const part of [...parts].sort((a,b)=>score(b)-score(a))){
    if(!keep.has(part)&&part.length+1<=remaining){keep.add(part);remaining-=part.length+1}
  }
  return parts.filter(x=>keep.has(x)).join('\n')
}
export function comparison(items,raw,posting,connected,failure='',reduced=false){
  if(!items.length)return 'No projects were identified. Check the Projects heading or connect a matching profile to compare alternatives.'
  if(!posting.trim())return 'No posting text available. Add the job description to compare projects for this role.'
  let ranked
  try{
    const {ranking}=JSON.parse(raw)
    if(Array.isArray(ranking)&&new Set(ranking.map(x=>x.id)).size!==ranking.length){
      failure='The AI ranked a project more than once.'
    }else if(ranking.length===items.length){
      // Model supplies order and source selections only. Never render generated claims.
      const compact=s=>s.replace(/\s+/g,' ').trim()
      const ordered=ranking.map(({id,evidence,requirement,reason})=>{
        const item=items.find(x=>x.id===id)
        // Chrome occasionally wraps a verbatim posting excerpt in matching quotes.
        if(typeof requirement==='string')requirement=requirement.trim().replace(/^"([\s\S]+)"$|^“([\s\S]+)”$/,'$1$2')
        if(!item||reason!==undefined||typeof evidence!=='string'||compact(evidence)!==compact(item.text)||
          typeof requirement!=='string'||norm(requirement).length<7||!compact(posting).includes(compact(requirement)))throw Error()
        const shared=signals.filter(([,re])=>re.test(item.text)&&re.test(requirement)).map(([label])=>label)
        const fit=shared.length?'Both mention '+shared.join(', ')+'.':'No clear shared terms for this requirement. Check for transferable experience.'
        return {...item,matched:shared.length>0,reason:fit+' Project — “'+item.text+'” Posting excerpt — “'+requirement.trim()+'”'}
      })
      ranked=ordered
    }
  }catch{/* Invalid, incomplete and generic replies use the local comparison. */}
  const list=ranked||items
  const seats=Math.max(1,list.filter(x=>x.selected).length)
  const supported=item=>ranked?item.matched:item.matches.length>0
  const additions=list.slice(0,seats).filter(x=>!x.selected&&supported(x))
  const lines=list.map((item,i)=>{
    const {selected,reason,matches,text,name}=item
    const fit=supported(item)
    const replacement=i>=seats&&selected?additions.shift():null
    const action=selected?(replacement&&(ranked||replacement.score>item.score)?'Replace with '+replacement.name:fit?'Keep':'Deprioritize'):
      i<seats&&fit?'Consider adding':'Leave out'
    const why=reason||((matches.length?'Shared posting terms include '+matches.join(', ')+'.':'Few direct matches to the posting.')+' '+text)
    return (i+1)+'. '+name+' · '+(selected?'On résumé':item.limits?.includes('Course project')?'Course project':'Alternative')+' · '+action+'\n'+why
  })
  const intro=[ranked?(reduced?'On-device AI ranked projects using posting excerpts and project details.':'On-device AI ranked projects by fit for this role.'):
    (failure||'The AI response failed checks for a complete ranking with verifiable posting excerpts.')+' Ranked locally by shared terms in the job description and project examples.',
    list.some(x=>!x.selected)?'Alternatives include up to three profile projects shortlisted by shared terms.':'',
    !connected?'Connect a matching profile to compare additional projects.':!list.some(x=>x.selected)?'No current project section identified.':!list.some(x=>!x.selected)?'No additional projects found.':''].filter(Boolean).join(' ')
  return [intro,...lines].join('\n\n')
}

// Use all known project names, independently of the three-alternative ranking cap.
// Presence means a literal name match, not proof of ownership or results.
export function projectSources(rows,profile,previous){
  const sources=new Map()
  function record(name,source){
    const key=norm(name)
    if(key.length<2||!name.trim())return
    if(!sources.has(key))sources.set(key,{key,name,origins:new Set()})
    sources.get(key).origins.add(source)
  }
  for(const row of rows)if(row.section==='project')record(label(row.text.replace(/^[•▪◦*-]\s+/,'')),'résumé')
  for(const item of profile?.items||[]){
    if(portfolioItem(profile,item))
      record(label(item.text.replace(/^[•▪◦*-]\s+/,'')),'profile')
  }
  for(const item of profile?.learning?.projects||[])if(item.projectStatus==='Passed')record(item.name,'profile')
  for(const row of previous)if(row.section==='project')record(label(row.text.replace(/^[•▪◦*-]\s+/,'')),'earlier version')
  const current=rows.map(r=>({...r,key:' '+norm(r.text)+' '}))
  return [...sources.values()].map(({name,key,origins})=>{
    const hits=current.filter(r=>r.key.includes(' '+key+' '))
    const ids=hits.map(r=>r.id)
    const locations=[...new Set(hits.map(r=>r.field==='resume'?'résumé':'cover letter'))]
    const source=ids.length?locations.join(' and ')+' ('+ids.join(', ')+')':
      [...origins].join(' and ')+' · name not found in either current draft'
    return {name,key,ids,source,historical:origins.has('earlier version')}
  })
}

// A list of citations must match in place. With multiple projects, only
// accept unambiguous adjacent pairs such as "Atlas (R2) and Bloom (R3)".
function citationsMatch(sentence,mentions){
  const refs=[...sentence.matchAll(/\b[RL]\d+\b/gi)]
  if(!refs.length||!mentions.length)return true
  if(mentions.length===1)return refs.every(([id])=>mentions[0].ids.includes(id.toUpperCase()))
  const cited=new Set()
  for(const ref of refs){
    const prefix=' '+norm(sentence.slice(0,ref.index))
    const matches=mentions.filter(x=>prefix.endsWith(' '+x.key))
    if(matches.length!==1||!matches[0].ids.includes(ref[0].toUpperCase()))return false
    cited.add(matches[0])
  }
  return cited.size===mentions.length
}
export function checkAttribution(feedback,sources){
  const notes=new Set()
  const kept=[]
  for(const sentence of feedback.split(/(?<=[.!?])\s+|\n+|(?:[;,]\s*|\s+)(?:(?:and|but|yet|while)\s+)?(?=(?:your|the|this|my) (?:current )?(?:r[ée]sum[ée]|cv|cover letter|application|draft|materials) (?:already )?(?:lists?|mentions?|includes?|shows?|features?|contains?|highlights?)\b)/i)){
    // Ignore ordinary uses such as “forecast accuracy” and “a forecast of
    // revenue” only when checking single-word names. Keep full titles intact.
    const full=' '+norm(sentence)+' '
    const singles=' '+norm(sentence
      .replace(/\b([Aa]n?\s+)\p{Ll}+(?=\s+of\b)/gu,'$1')
      .replace(/\b\p{Ll}+\b(?=\s+(?:accuracy|quality|performance|metrics|analysis|management|skills|experience)\b)/gu,''))+' '
    const mentions=sources.filter(({key})=>(key.includes(' ')?full:singles).includes(' '+key+' '))
    const resume=/\br(?:é|e)sum(?:é|e)|\bcv\b/i.test(sentence)
    const letter=/\bletter\b/i.test(sentence)
    const draft=/\b(?:application|drafts?|materials|selected projects|project section|already (?:listed|included|featured)|it (?:also )?(?:lists|mentions|includes|shows))\b/i.test(sentence)
    const past=/\b(?:earlier|prior|previous|old|older|original) (?:draft|version|application|resume|cover letter)\b|(?:earlier|prior|previous|old|older|original) résumé/i.test(sentence)&&!/\b(?:current|now|latest)\b/i.test(sentence)
    const advice=sentence.search(/\b(?:consider adding|could add|should add|would add|could include|recommend adding)\b/i)
    const conflict=!citationsMatch(sentence,mentions)||mentions.some(({ids,key,historical})=>{
      if(past)return !historical
      if(advice>=0&&!(' '+norm(sentence.slice(0,advice))+' ').includes(' '+key+' ')&&
        !/\b(?:already|currently|is listed|is included|appears in|is on)\b/i.test(sentence.slice(advice)))return false
      if(/\b(?:not (?:in|on|listed|included)|missing from)\b/i.test(sentence)&&!ids.length)return false
      return (resume&&!ids.some(id=>id.startsWith('R')))||
        (letter&&!ids.some(id=>id.startsWith('L')))||(draft&&!ids.length)
    })
    for(const x of mentions)if(conflict||!x.ids.length)notes.add(x.name+' — '+x.source)
    if(!conflict)kept.push(sentence)
  }
  if(!notes.size)return feedback
  return [kept.join(' ').trim(),'Project name check\n'+[...notes].join('\n')].filter(Boolean).join('\n\n')
}
