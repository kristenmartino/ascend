// A position in the existing brief is an editing suggestion only. Never
// copy posting text, skill labels, IDs or private limitations into feedback.
const words=s=>s.match(/\bPower BI\b|[a-z][a-z0-9]*/gi)||[]
const singular=w=>w.toLowerCase().replace(/([^s])s$/,'$1')
const generic=/^(?:product|data|business|system|senior|manager|lead|team|manage|management|analyst|customer|technical|project|software|development|reporting|financial|analysis|support|service|platform|application|process|workflow|enterprise)$/i
const excluded=/\b(?:no|not|never|without|observed|shadowed|simulation|simulated|fictional|coursework|prototype)\b/i

// Called after structural review. Require a selected, linked employment
// record with the term in its actual text, never just a topic or skill.
export function summaryCandidate({role,skills,evidence},first){
 const title=new Set(words(role.title).map(singular))
 const duty=new Set(words(role.description))
 const opening=new Set(words(first.summary.map(p=>p.text).join(' ')).map(singular))
 const cited=new Set(first.summary.flatMap(p=>p.ids))
 let match
 for(const skill of skills){
   if(!first.skills.includes(skill.id))continue
   const term=words(skill.label)[0]
   if(!term||term.length<5)continue
   const key=singular(term)
   if(generic.test(key)||opening.has(key))continue
   if(key==='excel'&&!/\b(?:Microsoft Excel|MS Excel|(?:use|using|with|in|advanced|strong) Excel|Excel (?:workbooks?|formulas?|models?|skills?|reports?|proficiency|pivot tables?))\b/i.test(role.title+' '+role.description))continue
   const specialty=title.has(key)
   if(!specialty&&(!/^[A-Z]/.test(term)||!duty.has(term)))continue
   const index=evidence.findIndex(e=>!e.independent&&first.ids.includes(e.id)&&
     !cited.has(e.id)&&skill.links.includes(e.id)&&!excluded.test(e.text)&&
     !e.limits?.some(s=>words(s).some(w=>singular(w)===key))&&
     words(e.text).some(w=>specialty?singular(w)===key:w===term))
   if(index<0)continue
   if(specialty)return index+1
   match??=index+1
 }
 return match
}
