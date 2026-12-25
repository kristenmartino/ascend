// A reference is an ordered list of pointers, never a second source of facts.
// Keep private reference metadata out of shared drafts and model requests.
import {classify} from './foundation-roles.mjs'
import {styleInstructions} from './quality/library.mjs'
import {resumeLines} from './resume-sections.mjs'
const norm=s=>String(s??'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const words=s=>new Set(norm(s).split(' ').filter(w=>w.length>2||['ai','bi','ml'].includes(w)))
const overlap=(a,b)=>[...a].filter(k=>b.has(k))
const name=s=>norm(s?.split('\n')[0])
const line=x=>typeof x==='string'&&x.length>0&&x.length<=2000&&!/[\r\n\0]/.test(x)
const list=(a,max)=>Array.isArray(a)&&a.length<=max&&a.every(line)
const independent=(p,x)=>x.job==='EMP-INDEPENDENT'||p.jobs.some(j=>x.job===j.id&&/independent|portfolio/i.test(j.name))
export function validateLibrary(p){
  const l=p.library
  if(l===undefined)return
  if(!l||l.owner!==p.name||!Array.isArray(l.projects)||l.projects.length>300||
    (l.storyTopics!==undefined&&(!l.storyTopics||typeof l.storyTopics!=='object'||Array.isArray(l.storyTopics)||
      !Object.values(l.storyTopics).every(topics=>list(topics,100))))||
    new Set(l.projects.map(x=>x?.id)).size!==l.projects.length||
    l.projects.some(x=>p.items.some(i=>i.id===x?.id)||p.learning?.projects.some(i=>i.id===x?.id))||
    !l.projects.every(x=>x&&[x.id,x.name,x.summary,x.status].every(line)&&list(x.tags,100)&&list(x.ids,80))||
    !Array.isArray(l.stars)||l.stars.length>100||!l.stars.every(x=>x&&line(x.label)&&line(x.family)&&
      p.roles.some(r=>r.id===x.family)&&list(x.ids,400)&&x.ids.every(id=>p.items.some(i=>i.id===id))&&list(x.skills,300)&&
      (x.key===undefined||(/^[a-f0-9]{64}$/.test(x.key)&&Number.isSafeInteger(x.revision)&&x.revision>0&&
        typeof x.skillsLast==='boolean'&&list(x.exact,400)&&x.exact.every(id=>x.ids.includes(id))&&
        list(x.related,60)&&x.related.every(id=>p.roles.some(r=>r.id===id))))))
    throw Error('Check the career library owner, projects and starred references.')
  if(!Array.isArray(l.styles))throw Error('Choose a valid writing preference list.')
  styleInstructions(l.styles)
}
export function importProjects(p,file){
  if(file?.subject!==p.name||file.file!=='projects'||file.schema_version!=='1.0.0'||!Array.isArray(file.projects))
    throw Error('Choose the matching Career Knowledge Base projects.json.')
  const projects=file.projects.map(x=>({id:x.id,name:x.name,summary:x.summary,status:x.evidence_status,
    tags:x.technologies,ids:x.accomplishment_ids.filter(id=>p.items.some(i=>i.id===id&&independent(p,i)))}))
  const next={...p,library:{owner:p.name,stars:[],styles:[],...p.library,projects}}
  validateLibrary(next)
  return next
}
export function reference(p,resume,label,family,approximate=false){
  if(!resume||name(resume)!==name(p.contact))return null
  const body=norm(resume),ordered=[]
  for(const i of p.items){
    let position=body.indexOf(norm(i.text))
    if(position<0&&approximate){
      // Legacy wording can signal placement, never wording or approval.
      const terms=words(i.text)
      const hit=resume.split(/\r?\n/).find(s=>terms.size>=5&&overlap(terms,words(s)).length>=Math.max(5,terms.size*.62))
      if(hit)position=body.indexOf(norm(hit))
      const linked=p.library?.projects.find(x=>x.status==='Confirmed'&&x.ids.includes(i.id)&&(' '+body+' ').includes(' '+norm(x.name)+' '))
      if(linked)position=body.indexOf(norm(linked.name))
    }
    if(position>=0)ordered.push({id:i.id,position})
  }
  if(approximate){
    // A résumé may predate the approved wording. Match the most distinctive
    // terms of each passage to one example, without retaining the passage.
    for(const line of resume.split(/\r?\n/)){
      const tokens=words(line)
      if(tokens.size<6)continue
      const hits=p.items.map(x=>{
        const terms=words(x.text)
        const n=overlap(terms,tokens).filter(k=>!/^(and|for|with|the|from|that|into|this|across|using|used|work|business|team)$/.test(k)).length
        return {id:x.id,n,fit:n/Math.sqrt(tokens.size*terms.size)}
      }).sort((a,b)=>b.fit-a.fit)
      const best=hits[0]
      if(best?.n>=3&&best.fit>=.19&&best.fit>(hits[1]?.fit||0)*1.2&&!ordered.some(x=>x.id===best.id))
        ordered.push({id:best.id,position:body.indexOf(norm(line))})
    }
  }
  const skills=p.skills.filter(s=>(' '+body+' ').includes(' '+norm(s.label)+' ')).sort((a,b)=>body.indexOf(norm(a.label))-body.indexOf(norm(b.label))).map(s=>s.id)
  return ordered.length||skills.length?{label,family,ids:ordered.sort((a,b)=>a.position-b.position).map(x=>x.id),skills}:null
}
export function withHistory(p,jobs){
  if(!p)return p
  const references=[]
  for(const j of jobs){
    for(const v of (j.versions||[]).slice().reverse()){
      if(!v.approvedAt||!v.approvedBy||!v.resume||name(v.resume)!==name(p.contact))continue
      const ref=reference(p,v.resume,j.title,v.tailoring?.familyId||'')
      if(ref){references.push({...ref,job:j.id,number:v.number});break}
    }
  }
  return {...p,references}
}
export function matchReferences(p,job,family,choice=p.foundationChoice||{}){
  if(choice.mode==='none')return {prior:[],support:[],mode:'none',boost:()=>0}
  const q=words(job.title+' '+job.description)
  const score=x=>overlap(words(x.label),q).length+x.ids.reduce((n,id)=>n+
    (family.lead.includes(id)?3:0)+overlap(words(p.items.find(i=>i.id===id)?.text),q).length/5,0)
  const best=arr=>arr.map(ref=>({ref,n:score(ref)})).sort((a,b)=>b.n-a.n).map(x=>x.ref)
  const stars=p.library?.stars||[]
  const title=classify(p,job.title)
  const posting=' '+norm(job.description)+' '
  const relevant=title||family.keywords.filter(k=>norm(k).length>=4&&posting.includes(' '+norm(k)+' ')).length>=2
  const eligible=stars.filter(x=>!x.key||relevant).filter(x=>x.family===family.id||x.related?.includes(family.id))
  const titleTerms=words(job.title)
  const rank=x=>{
    // Average the evidence contribution so longer résumés do not win by default.
    const specific=overlap(words(x.label),titleTerms).length
    const topic=/\bai\b|machine learning|llm/i.test(job.description)&&/\bai\b/i.test(x.label)||
      /data platform|data product|data engineering/i.test(job.description)&&/data product/i.test(x.label)
    return (title?.label===x.label?8:0)+specific*2+(topic?4:0)+score(x)/Math.max(1,x.ids.length)
  }
  const ranked=eligible.map(x=>({x,n:rank(x)})).sort((a,b)=>b.n-a.n||(b.x.revision||0)-(a.x.revision||0))
  const star=Number.isInteger(choice.index)?stars[choice.index]:ranked[0]?.x
  // Require a distinct area of emphasis and a new example. A single generic
  // term such as "data" or "manager" is insufficient for a second résumé.
  const emphasis=[
    [/\bai\b/i,/\b(ai|llms?|machine learning|artificial intelligence|generative ai)\b/i],
    [/data product/i,/\bdata (products?|platforms?|engineering|pipelines?)\b/i],
    [/\bbi analyst/i,/\b(business intelligence|power bi|tableau)\b/i],
    [/business analyst/i,/\b(business analysis|business analyst|requirements gathering|uat)\b/i],
    [/delivery lead/i,/\b(project management|delivery lead|project plans?|cutover)\b/i],
    [/solutions? architect/i,/\bsolutions? (architect|architecture|engineering)\b/i]
  ]
  const support=[]
  if(star)for(const [label,pattern] of emphasis){
    if(label.test(star.label)||!pattern.test(job.title+' '+job.description))continue
    const extra=stars.filter(x=>label.test(x.label)&&!support.includes(x)&&
      x.ids.some(id=>!star.ids.includes(id))).sort((a,b)=>rank(b)-rank(a))[0]
    if(extra)support.push(extra)
    if(support.length===2)break
  }
  const close=star?.key&&title?.label===star.label&&star.ids.length>=2&&job.descriptionKind!=='summary'&&
    star.skills.some(id=>p.skills.some(s=>s.id===id&&posting.includes(' '+norm(s.label)+' ')))
  const mode=!star?'none':choice.mode==='start'||choice.mode==='reference'?choice.mode:close?'start':'reference'
  const prior=best((p.references||[]).filter(r=>r.job!==job.id&&(r.family?r.family===family.id:
    overlap(words(r.label),words(job.title)).some(w=>!['senior','manager','lead','analyst'].includes(w))))).slice(0,3)
  function boost(id,key='ids'){
    const i=star?.[key]?.indexOf(id)??-1
    return (i<0?0:(mode==='start'?6:3)+3/(1+i))+
      support.filter(x=>x[key].includes(id)).length*.8+prior.filter(r=>r[key].includes(id)).length*.7
  }
  return {star,prior,support,mode,boost}
}
const ai=/\b(ai|llms?|agents?|agentic|rag|gpt|genai|generative|machine learning|artificial intelligence|claude|openai|langchain|retrieval|embeddings?|chatbot|transformers?)\b/i
const group=id=>id.replace(/^(IND-SIFT|TW-REPORT).*/,'$1')
export function inventory(p,job,request=''){
  const title=words(job.title),jd=words(job.description),ask=words(request)
  const seen=norm(job.resume),rows=[]
  function add(id,label,text,kind,extra='',limits=[]){
    const terms=words([label,text,extra].join(' '))
    const matches=overlap(terms,jd).filter(w=>!['with','and','the','for','from','that','have','will','our','you','your','work','are','this','use'].includes(w))
    const isAI=ai.test([label,text,extra].join(' '))
    const named=norm(label).length>=3&&(' '+norm(request)+' ').includes(' '+norm(label)+' ')
    const score=(named?100:0)+(isAI&&ai.test(request)?20:0)+overlap(terms,ask).length*4+
      overlap(terms,title).length*3+matches.length+(isAI&&ai.test(job.title)?6:0)
    rows.push({id,label,text,kind,limits,score,matches,isAI,named,included:seen.includes(norm(text))||
      (label.length>3&&(' '+seen+' ').includes(' '+norm(label)+' '))})
  }
  const catalog=p.library?.projects||[]
  for(const i of p.items.filter(x=>independent(p,x))){
    const link=catalog.find(x=>x.status==='Confirmed'&&x.ids.includes(i.id))
    add(i.id,link?.name||i.text.split(':')[0],i.text,'portfolio',link?.tags.join(' '),i.limits)
  }
  for(const x of p.learning?.projects||[])if(x.projectStatus==='Passed')
    add(x.id,x.name,x.text,'course',x.match.join(' '),[x.scope])
  for(const x of catalog)if(x.status!=='Confirmed'||!x.ids.length)
    add(x.id,x.name,x.summary,'review',x.tags.join(' '),[x.status])
  return rows.sort((a,b)=>b.score-a.score)
}
export function uniqueProjects(rows){
  const seen=new Set()
  return rows.filter(x=>{
    const k=x.kind+':'+group(x.id)
    if(seen.has(k))return false
    seen.add(k)
    return true
  })
}
export function wantsProjects(s){
  return /\b(?:add|include|insert|append|incorporate)\b/i.test(s)&&/\bprojects?\b/i.test(s)&&
    !/\b(?:avoid|without|never|not|don't|don’t|discuss|before|should|could i)\b/i.test(s)
}
export function projectChoices(p,job,request){
  const rows=inventory(p,job,request)
  const used=new Set(rows.filter(x=>x.included).map(x=>group(x.id)))
  const named=rows.some(x=>x.named)
  return uniqueProjects(rows.filter(x=>!used.has(group(x.id))&&(named?x.named:
    ai.test(request)?x.isAI:/\ball\b/i.test(request)&&!/relevant/i.test(request)||x.score>0)))
}
export function insertProjects(p,job,ids,request){
  if(!p||!name(job.resume)||name(job.resume)!==name(p.contact)||!ids.length)throw Error('Reconnect the matching profile.')
  const rows=projectChoices(p,job,request).filter(x=>ids.includes(x.id)&&x.kind!=='review')
  if(rows.length!==ids.length)throw Error('Project selection changed. Review the current résumé.')
  let resume=job.resume
  const nl=resume.includes('\r\n')?'\r\n':'\n'
  for(const [kind,heading] of [['portfolio','SELECTED INDEPENDENT PROJECTS'],['course','SELECTED COURSE PROJECTS']]){
    const bullets=rows.filter(x=>x.kind===kind).map(x=>'• '+(kind==='course'?x.label+' — ':'')+x.text)
    if(!bullets.length)continue
    if(bullets.some(x=>/[\r\n\0]|https?:|\S+@\S+/.test(x)))throw Error('Check the project text before inserting.')
    const lines=resumeLines(resume)
    const found=lines.find(r=>r.section==='heading'&&norm(r.text)===norm(heading))
    const before=lines.find(r=>r.section==='heading'&&/^(education|credentials|certifications|training|selected course projects)/i.test(r.text))
    const at=found?found.start+found.text.length:before?.start??resume.length
    const block=found?nl+bullets.join(nl):(before?'':nl+nl)+heading+nl+bullets.join(nl)+(before?nl+nl:'')
    resume=resume.slice(0,at)+block+resume.slice(at)
  }
  return {resume}
}

// A writing preference is an explicit decision about one existing example.
// Keep the source record and every scope limit in the exported profile.
export function wordingOptions(p,job){
  if(!job.resume||name(job.resume)!==name(p.contact))return []
  const options=[]
  for(const row of resumeLines(job.resume)){
    if(!['experience','project'].includes(row.section)||!row.employer||row.prefix||!row.editable)continue
    const text=row.text.replace(/^[•▪◦*-]\s+/,'')
    if(!line(text)||text.length>600||/https?:|\S+@\S+/.test(text)||p.items.some(x=>norm(x.text)===norm(text)))continue
    const candidates=p.items.filter(i=>p.jobs.some(j=>j.id===i.job&&norm(j.name)===norm(row.employer)))
      .map(i=>({i,similarity:overlap(words(i.text),words(text)).length/Math.max(1,words(i.text).size,words(text).size)}))
      .sort((a,b)=>b.similarity-a.similarity)
    const best=candidates[0]
    if(best?.similarity>=.55&&best.similarity>(candidates[1]?.similarity||0))
      options.push({row,text,item:best.i})
  }
  return options
}
