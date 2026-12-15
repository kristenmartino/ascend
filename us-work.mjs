// U.S. screening facts belong in the candidate's saved answers. No answer is
// inferred from a résumé, phone number, citizenship, or an employer's country.
const normalize=value=>String(value||'').normalize('NFKC').replace(/[‘’]/g,"'").replace(/[–—]/g,'-')
  .replace(/\b(?:united states(?: of america)?|u\.s\.?(?:a\.?)?|usa)\b\.?/gi,'USA')
  .replace(/\bUS\b/g,'USA').toLowerCase().replace(/\s+/g,' ').trim()
const state=/,\s*(?:AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b/
const foreign=/\b(?:canada|canadian|ontario|toronto|mexico|latam|north america|global|worldwide|anywhere in the world|international|emea|apac|uk|united kingdom|europe|australia|india|germany|ireland|france|brazil|japan|singapore|non[- ]usa|outside (?:the )?usa)\b/i

function usLocation(job,explicit){
  const location=normalize(job?.location)
  if(foreign.test(location)||job?.country&&normalize(job.country)!=='usa')return false
  if(/\busa\s*(?:or|and|\/|&)\s*(?!usa\b|us hub\b|remote\b|hybrid\b)[a-z]/.test(location))return false
  if(explicit)return true
  if(/\busa (?:eastern|central|pacific|mountain|business|time|working|office|hours)\b/.test(location))return false
  return /\busa\b/.test(location)||state.test(job?.location||'')||normalize(job?.country)==='usa'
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
  prompt=prompt.replace(/^(will|would|do) you (require|need) (.+) (now or in the future|in the future|now|currently)$/,'$1 you $4 $2 $3')
  if(!need.test(prompt))return ''
  if(/\b(?:now|currently)\b/.test(prompt)&&/\b(?:future|ever)\b/.test(prompt))return 'sponsorUS'
  if(/\b(?:now|currently)\b/.test(prompt)||/^do you /.test(prompt)&&!/\bfuture\b/.test(prompt))return 'sponsorNowUS'
  return 'sponsorFutureUS'
}
export const workKeys=new Set(['workUS','workFreeUS','sponsorUS','sponsorNowUS','sponsorFutureUS'])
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

