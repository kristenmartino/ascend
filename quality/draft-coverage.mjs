// Only use approved skills linked to the job where the action was performed.
// A parenthetical detail belongs to the approved label, never infer it from a tool.
const absent=/\b(?:without|except|no|never|not|observed|planned|proposed|exposure|training only|unverified|hypothetical)\b/i
const toolName=s=>s.label.match(/^([A-Za-z][\w+#.-]*(?: [A-Za-z][\w+#.-]*){0,2})(?: \([^()]+\))?$/)?.[1]
const normalize=t=>' '+t.toLowerCase().replace(/[^a-z0-9+#]+/g,' ').trim()+' '
const mentions=(text,name)=>normalize(text).includes(normalize(name))
const applied=/\b(?:wrote|used|using|built|developed|implemented|designed|queried|automated|tested|validated|reconciled)\b/i
const method=/\b(?:validat\w*|reconcil\w*|discrepanc\w*|mismatch\w*|check\w*|verif\w*)\b/i
const asks=/\b(?:test\w*|troubleshoot\w*|data quality|validation|reconcil\w*|defects?)\b/i

function demonstrated(skill,records,role){
 const name=toolName(skill)
 if(!name||name.length<2||/\b(?:and|or)\b/i.test(name)||skill.basis==='portfolio')return 0
 const named=mentions(role,name)
 let rank=0
 for(const {id,text,source} of records){
   if(!skill.links.includes(id)||!source||source.independent)continue
   const clauses=t=>t.split(/[;.!?\n]+/).filter(c=>mentions(c,name))
   const evidence=clauses(source.text)
   const examples=clauses(text)
   if(!evidence.length||!examples.length||[...evidence,...examples].some(c=>absent.test(c)))continue
   if(source.limits?.some(c=>mentions(c,name)&&absent.test(c)))continue
   if(!examples.some(c=>applied.test(c))||!evidence.some(c=>applied.test(c)))continue
   const check=asks.test(role)&&examples.some(c=>method.test(c))&&evidence.some(c=>method.test(c))
   rank=Math.max(rank,named?3:check?2:1)
 }
 return rank
}

export function alignSkills(skills,pool,records,role){
 if(!records.length||skills.length>6)return skills
 const description=role.title+' '+role.description
 const ranked=pool.map(s=>({...s,rank:demonstrated(s,records,description)}))
 const next=[...skills]
 for(const skill of ranked.filter(s=>s.rank>=2&&!skills.includes(s.id)).sort((a,b)=>b.rank-a.rank)){
   if(next.some(id=>ranked.find(s=>s.id===id)?.label===skill.label))continue
   if(next.length===6){
     // Displace only a lower-ranked, incidental tool. Keep the lead skill.
     const i=next.findLastIndex((id,i)=>i>0&&ranked.some(s=>s.id===id&&s.rank===1))
     if(i<0)break
     next.splice(i,1)
   }
   const before=next.findIndex((id,i)=>i>0&&ranked.some(s=>s.id===id&&s.rank===1))
   next.splice(before<0?next.length:before,0,skill.id)
 }
 return next.every((id,i)=>skills[i]===id)?skills:next
}

// Recover a distinct, relevant responsibility lost during revision. Propose
// only earlier generated text from the same brief. The caller must validate
// the whole candidate again and include the passage in the factual audit.
const duties=[
 [/\b(?:requirements|documentation|specifications|user stories)\b/i,/\b(?:user stories|scop(?:e|ed|ing) projects|project documentation)\b/i],
 [/\b(?:user needs|user experience|feedback|usability)\b/i,/\b(?:tester|user) feedback\b/i],
 [/\b(?:test\w*|quality assurance|releases?)\b/i,/\b(?:release readiness|failure cases|automated tests?|test cases?)\b/i],
 [/\b(?:reconcil\w*|data quality)\b/i,/\b(?:reconcil\w*|discrepancies|duplicate records)\b/i]
]
export function recoverDuty(brief,first,plan){
 if(!brief.bulletIds||!Array.isArray(first?.bullets)||!plan.bullets||plan.bullets.length>=4)return plan
 const covered=plan.bullets.map(b=>b.text).join(' ')
 for(const [job,proof] of duties){
   if(!job.test(brief.role.description)||proof.test(covered))continue
   for(const row of first.bullets){
     if(!Array.isArray(row?.ids)||row.ids.length!==1||typeof row.text!=='string'||!proof.test(row.text)||absent.test(row.text))continue
     const id=row.ids[0]
     const source=brief.evidence.find(e=>e.id===id&&e.independent)
     if(!source||!brief.bulletIds.includes(id)||!proof.test(source.text)||plan.ids.includes(id))continue
     const ids=plan.ids.slice()
     let skills=plan.skills
     if(ids.length===8){
       // Retain the exact bullet under the existing extra-position rule.
       // Protect the lead, citations and any skills the posting asks for.
       const cited=[...plan.summary,...plan.letter,...plan.answers].flatMap(r=>r.ids)
       const records=plan.experience?.map(r=>r.ids[0])||[]
       const options=ids.slice(1).filter(key=>!cited.includes(key)&&records.includes(key)&&
         brief.employment?.some(g=>g.includes(key)&&g.filter(k=>ids.includes(k)).length===1))
       const retained=key=>plan.skills.filter(id=>brief.skills.find(s=>s.id===id)?.links.some(k=>
         k!==key&&ids.includes(k)&&brief.evidence.some(e=>e.id===k&&!e.independent)))
       const choices=options.map(key=>({key,kept:retained(key)})).sort((a,b)=>b.kept.length-a.kept.length)
       const choice=choices.find(({kept})=>kept.length>=3&&plan.skills.every((id,i)=>{
         if(kept.includes(id))return true
         const name=toolName(brief.skills.find(s=>s.id===id))
         return i>0&&name&&!mentions(brief.role.title+' '+brief.role.description,name)
       }))
       if(!choice)continue
       skills=choice.kept
       ids.splice(ids.indexOf(choice.key),1)
     }
     return {...plan,skills,ids:[...ids,id],bullets:[...plan.bullets.slice(0,1),{text:row.text,ids:[id]},...plan.bullets.slice(1)]}
   }
 }
 return plan
}
