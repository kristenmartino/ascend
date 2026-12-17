// U.S. screening facts belong in the candidate's saved answers. No answer is
// inferred from a résumé, phone number, citizenship, or an employer's country.
const normalize=value=>String(value||'').normalize('NFKC').replace(/[‘’]/g,"'").replace(/[–—]/g,'-')
  .replace(/\b(?:united states(?: of america)?|u\.s\.?(?:a\.?)?|usa)\b\.?/gi,'USA')
  .replace(/\bUS\b/g,'USA').toLowerCase().replace(/\s+/g,' ').trim()
// A state name is useful evidence. Some postal abbreviations are also
// country codes, and Georgia can be a country. Require corroboration there.
const states=new Set(('alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|district of columbia|'+
  'florida|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|'+
  'louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|'+
  'new hampshire|new jersey|new mexico|new york|north carolina|north dakota|'+
  'ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|tennessee|texas|utah|'+
  'vermont|virginia|washington|west virginia|wisconsin|wyoming').split('|'))
const postal=/^(?:AK|AZ|AR|AL|CA|CO|CT|DC|DE|FL|GA|HI|IA|ID|IL|IN|KS|KY|LA|MA|MD|ME|MI|MN|MO|MS|MT|NC|ND|NE|NH|NJ|NM|NV|NY|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VA|VT|WA|WI|WV|WY)$/
const ambiguous=/^(?:AL|AR|AZ|CA|CO|DE|GA|ID|IL|IN|KY|LA|MA|MD|ME|MN|MO|MS|MT|NC|NE|PA|SC|SD|TN|VA|WA)$/
const foreign=/\b(?:canada|canadian|ontario|toronto|(?<!new )mexico|latam|north america|global|worldwide|anywhere in the world|international|emea|apac|uk|united kingdom|europe|australia|india|new zealand|portugal|spain|netherlands|germany|ireland|france|brazil|japan|singapore|non[- ]usa|outside (?:the )?usa)\b/i

function usLocation(job,explicit){
  const country=normalize(job?.country)
  if(country&&country!=='usa'&&country!=='us')return false
  const location=String(job?.location||'').normalize('NFKC').replace(/[–—]/g,'-').trim()
  if(foreign.test(normalize(location)))return false
  // Check each side of mixed locations independently. "Remote" is
  // neutral, while an unknown second geography requires manual review.
  const places=location.split(/\s+(?:or|and)\s+|[|·;/&]/i)
  let known=!!country,uncertain=false,regions=0,stateNote=false
  for(const place of places){
    const part=normalize(place).replace(/\b(?:remote|hybrid|on[- ]?site|in[- ]office|fully remote)\b/g,' ')
      .replace(/[()]/g,' ').replace(/^[,\s-]+|[,\s-]+$/g,'').replace(/\s+/g,' ')
    if(!part)continue
    // A state eligibility annotation can corroborate a US posting, but
    // it is not a job location by itself.
    if(part.endsWith(' eligibility unconfirmed')){
      if(!states.has(part.slice(0,-' eligibility unconfirmed'.length)))return false
      stateNote=true
      continue
    }
    regions++
    if(/\busa[- ](?:eastern|central|pacific|mountain|business|time|working|office|hours|[ecpm][ds]?t)\b/.test(part))return false
    if(/^(?:usa|usa only|anywhere in (?:the )?usa)$|(?:,| -)\s*usa$/.test(part)){known=true;continue}
    const region=part.split(',').at(-1).trim()
    if(states.has(region)||/^washington,? d\.?c\.?$/.test(part)){known=true;continue}
    const code=place.replace(/\b(?:remote|hybrid|on[- ]?site)\b/gi,'').trim().replace(/[)\s,-]+$/,'').match(/(?:^|[,\s(-])([A-Z]{2})$/)?.[1]
    if(region==='georgia'||postal.test(code)){
      if(region==='georgia'||ambiguous.test(code))uncertain=true
      else known=true
      continue
    }
    // A country field also supports city-only locations.
    if(!country||places.length>1||part.includes(','))return false
  }
  if(uncertain&&!country)return regions===1&&stateNote
  return known||(explicit&&!stateNote)
}

// Strip only recognized examples and informational notes. Keep conditions,
// negation, multiple questions and other countries out of automatic reuse.
function wording(label){
  return normalize(label).replace(/^\d+[.)]\s*/,'').replace(/[✱*]+$/,'').trim()
    .replace(/\s*\((?:note:?\s*)?(?:visa )?sponsorship (?:by [a-z0-9 .&'-]{1,55} )?(?:is )?not available[.]?\)[.]?$/,'')
    .replace(/\s*\(please mark yes if you are currently working on a student visa or opt\)$/,'')
    .replace(/\s*\((?:i\.e\.|e\.g\.) [a-z0-9, .\/-]{1,100}\)(?=\??$)/,'')
    .replace(/\? this would include if currently working on visas such as [a-z0-9, .\/-]+ employment-authorized statuses\.$/,'?')
    .replace(/[?.,:]\s*$/,'').replace(/,/g,'').trim()
}
const auth=/^(?:are you (?:currently )?(?:legally )?(?:authorized|authorised|eligible|permitted)|do you (?:currently )?have (?:the )?(?:legal )?(?:right|authorization|authorisation|permission)|can you legally) (?:to )?work(?: in (?:the )?(?:usa|country (?:where this (?:job|position|role) is (?:based|located)|in which you are applying|for which you (?:applied|are applying)|of employment)))?$/
const need=/^(?:do|will|would) you (?:(?:now|currently)(?: or (?:will you )?(?:(?:at any (?:point|time) )?in the future|ever))? |(?:at any (?:point|time) )?in the future |ever )?(?:require|need)(?: now or in the future)? (?:(?:any form of |any )?(?:visa |work visa |employment visa |employment |immigration |employer |the company's )?sponsorship|a (?:work )?visa)(?: for (?:an? )?(?:immigration-related employment benefit|employment authorization|work authorization|(?:work |employment )?visa(?: status)?)| to (?:legally )?work(?: for the employer)?(?: in (?:the )?usa)?| to (?:obtain or )?maintain authorization to work in (?:the )?usa)?$/

export function usQuestion(job,q){
  if(!q?.label||q.personal||q.blocked||!['text','textarea','radio','select-one','combo'].includes(q.kind))return ''
  const t=wording(q.label)
    .replace(/\b(?:now or at any time in the future|now or any time in the future|now or anytime in the future|now or in future)\b/,'now or in the future')
    .replace(/\b(?:in the united states of america|in the us)$/,'in the usa')
    .replace(/\b(?:employment based|employment-based) sponsorship\b/,'employment sponsorship')
  if(foreign.test(t)||!usLocation(job,/\busa\b/.test(t)))return ''
  if(auth.test(t))return 'workUS'
  // Unrestricted work is a separate saved fact from basic eligibility.
  const anyEmployer=t.replace(/ for any employer(?= in (?:the )?usa$|$)/,'')
  if(anyEmployer!==t&&auth.test(anyEmployer))return 'workFreeUS'
  const plain=t.replace(/^can you work /,'can you legally work ').replace(/ without (?:any restrictions|(?:the need for |requiring |the need of )?(?:any |employer |visa |immigration )?sponsorship(?: now or in the future)?)$/,'')
  if(job&&t.includes(' without ')&&auth.test(plain))return 'workFreeUS'
  const employer=normalize(job?.company)
  let prompt=t.replace(/^in order for you to obtain or to maintain employment eligibility /,'')
    .replace(/^do you now require or will you in the future require /,'do you now or in the future require ')
  prompt=prompt.replace(/^will you require immigration sponsorship at any point in the future /,'will you in the future require immigration sponsorship ')
  if(employer){
    prompt=prompt.replace(' to work for '+employer+' in ',' to work for the employer in ')
      .replace(' or work authorization support from '+employer+' to legally work ',' to legally work ')
  }
  // Match the longest time qualifier before moving it ahead of the verb.
  prompt=prompt.replace(/ to work for (?:our company|this company)(?= in |$)/,' to work for the employer')
    .replace(/^(will|would|do) you (require|need) (.+?) (now or in the future|in the future|now|currently)$/,'$1 you $4 $2 $3')
  if(!need.test(prompt))return ''
  if(/\b(?:now|currently)\b/.test(prompt)&&/\b(?:future|ever)\b/.test(prompt))return 'sponsorUS'
  if(/\b(?:now|currently)\b/.test(prompt))return 'sponsorNowUS'
  if(/\b(?:future|ever)\b/.test(prompt))return 'sponsorFutureUS'
  // “Do” and “will” alone do not specify a sponsorship period.
  return 'sponsorGeneralUS'
}
export const workKeys=new Set(['workUS','workFreeUS','sponsorUS','sponsorGeneralUS','sponsorNowUS','sponsorFutureUS'])
export function binaryAnswer(key,value){
  const t=normalize(value)
  if(t==='yes'||t==='no')return t==='yes'?'Yes':'No'
  if(key==='sponsorUS'&&t==='no - i am authorized to work in the usa and will not require sponsorship at any point in the future.')return 'No'
  return ''
}
export function optionFor(key,value,q){
  const answer=binaryAnswer(key,value)
  if(!answer)return ''
  if(!q.choices?.length)return answer
  const matches=q.choices.filter(choice=>binaryAnswer(key,choice)===answer)
  return matches.length===1?matches[0]:''
}

// Validate only explicit answers. A combined Yes does not identify the
// period. Untimed sponsorship and work authorization are separate facts.
export const sponsorshipPeriods=Object.freeze(['sponsorUS','sponsorNowUS','sponsorFutureUS'])
export function inconsistentSponsorship(both,now,future){
  return (both==='No'&&(now==='Yes'||future==='Yes'))||
    (both==='Yes'&&now==='No'&&future==='No')
}
// Add role may have no country or location. Compare explicit periods on
// this form only, without classifying the role or authorizing any reuse.
function localPeriod(q){
  if(!q?.label||q.personal||q.blocked||!['text','textarea'].includes(q.kind))return ''
  const match=wording(q.label).match(/^(?:do|will|would) you (?:(now or in the future|in the future|currently|now|ever) )?(?:need|require) (?:visa |employment |work visa |immigration )?sponsorship(?: (now or in the future|in the future|currently|now|ever))?$/)
  if(!match||match[1]&&match[2])return ''
  const when=match[1]||match[2]
  if(!when)return ''
  if(when==='now or in the future')return 'both'
  return when==='currently'||when==='now'?'now':'future'
}
export function sponsorshipConflict(questions,answers,job){
  const facts=new Map()
  const unlocated=job&&!normalize(job.country)&&!normalize(job.location)
  for(const [i,q] of questions.entries()){
    const key=usQuestion(job,q)||(unlocated&&localPeriod(q))
    if(!sponsorshipPeriods.includes(key)&&!['both','now','future'].includes(key))continue
    const value=binaryAnswer(key,answers[i])
    if(!value)continue
    if(facts.has(key)&&facts.get(key)!==value)return true
    facts.set(key,value)
  }
  return inconsistentSponsorship(...sponsorshipPeriods.map(key=>facts.get(key)))||
    inconsistentSponsorship(facts.get('both'),facts.get('now'),facts.get('future'))
}
