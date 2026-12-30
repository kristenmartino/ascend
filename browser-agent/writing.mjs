import {createRouter} from '../routing/models.mjs'
import {project} from '../routing/packet.mjs'
import {panelReview,panelSpec} from './panel.mjs'
import {hostedStrategy,protocol} from '../quality/hosted-strategy.mjs'
import {groundedVerdict} from '../quality/application-plan.mjs'
import {postingExcerpt} from '../quality/project-bullets.mjs'
import {repeatedProse} from '../quality/editorial.mjs'
import {makePdf} from '../application-pdf.mjs'
import {createHash} from 'node:crypto'
export async function writeForBrowser({profile,job,send,signal,research=null,questions=[]}){
 const stages=[]
 let audit
 async function dispatch(role,spec){
   signal.throwIfAborted()
   const raw=await send(role,spec)
   signal.throwIfAborted()
   stages.push({stage:role,model:spec.route.model,effort:spec.route.effort})
   return raw
 }
 const open=async route=>({destroy(){},async prompt(input){
   const packet=project(route,input)
   if(route.persona==='audit')audit=packet
   return route.persona==='critic'?panelReview(packet,dispatch):dispatch(route.persona,panelSpec(packet,route.persona))
 }})
 const models=createRouter({connectors:['high','medium'].map(effort=>({model:'gpt-6.3-astra',effort,open}))})
 const result=await hostedStrategy({profile,job,research,questions,models,signal})
 if(!audit||stages.at(-1)?.stage!=='audit')throw Error('Missing audit')
 return {result,stages,audit}
}
export function finishResume({profile,job,result,extra=[],requiredCredentials=[]}){
 const lines=result.resume.split('\n')
 const section=lines.indexOf('EDUCATION & CREDENTIALS')
 if(section<0)throw Error('Missing credentials section')
 for(const id of new Set(requiredCredentials)){
   const c=profile.learning.credentials.find(c=>c.id===id&&c.status==='Completed')
   if(!c||!profile.education.includes(c.label))throw Error('Credential missing or changed')
   if(!lines.slice(section+1).includes(c.label))lines.push(c.label)
 }
 const employment=result.trace.employmentWork
 const independent=result.trace.independentWork?.rows||[]
 const all=[...employment,...independent]
 const checked=all.filter(row=>!row.audited).map(({id,text})=>({id,text}))
 for(const {id,text} of extra){
  const source=profile.items.find(x=>x.id===id)
  if(!source||!text.trim()||text.length>260||/[\r\n•]/.test(text)||all.some(x=>x.id===id)||checked.some(x=>x.id===id)||lines.includes('• '+text))throw Error('Invalid addition')
  const anchors=all.filter(row=>profile.items.some(i=>i.id===row.id&&i.job===source.job))
  const index=Math.max(...anchors.map(row=>lines.indexOf('• '+row.text)))
  if(index<0||index>=lines.indexOf('EDUCATION & CREDENTIALS'))throw Error('Position missing')
  let slot=index+1
  while(lines[slot]?.startsWith('• '))slot++
  lines.splice(slot,0,'• '+text)
  checked.push({id,text})
 }
 const resume=lines.join('\n')
 if(repeatedProse(result.coverLetter,resume))throw Error('Repeated passage')
 const units=[]
 for(const part of ['independent','experience']){
  const records=[],passages=[]
  for(const row of checked){
   const {id,job:position,text,limits,contribution,others,scopes}=profile.items.find(x=>x.id===row.id)
   const independent=position==='EMP-INDEPENDENT'
   if(independent!==(part==='independent'))continue
   records.push({id,employer:profile.jobs.find(j=>j.id===position).name,independent,text,limits,contribution,others,scopes})
   passages.push({text:row.text,ids:[id]})
  }
  if(!passages.length)continue
  const text=passages.map(p=>p.text).join(' ')
  units.push({part,text,records,passages,title:job.title,company:job.company,duties:postingExcerpt(job,1400,text)})
 }
 return {resume,units}
}
export async function finalizeMaterials({profile,job,writing,extra,requiredCredentials,send,contact}){
 const {result,stages,audit}=writing
 const {resume,units}=finishResume({profile,job,result,extra,requiredCredentials})
 if(units.length){
  const list=[...audit.input.units.slice(0,2),...units]
  const spec=panelSpec({task:'package',persona:'audit',input:JSON.parse(JSON.stringify({version:protocol,units:list}))},'audit')
  const {rows}=JSON.parse(await send('audit',spec))
  if(!Array.isArray(rows)||rows.length!==list.length||!list.every((u,i)=>groundedVerdict(u,rows[i])))throw Error('Supplemental evidence needs review')
 }
 const coverLetter=result.coverLetter
 const documents={},files={}
 for(const kind of ['resume','coverLetter']){
   const first=contact['First Name'],last=contact['Last Name']
   const bytes=Buffer.from(await makePdf({resume,coverLetter,first,last,company:job.company,resumeLayout:result.trace.resumeLayout},kind))
   const name=[first,last,job.company,kind==='resume'?'Resume':'Cover_Letter'].map(s=>s.replace(/[^a-zA-Z0-9_-]+/g,'_')).join('_')+(job.reqId?'_'+job.reqId.replace(/[^a-zA-Z0-9_-]+/g,'_'):'')+'.pdf'
   if(!/^[a-zA-Z0-9_-]+\.pdf$/.test(name))throw Error('Unsafe filename')
   documents[kind]={name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
   files[name]=bytes
 }
 return {resume,coverLetter,files,documents,stages:units.length?[...stages,{stage:'supplement audit',model:'gpt-6.3-astra',effort:'high'}]:stages}
}

// Writing and source checks end here. Only a separate draft runner may touch the website.
import {draftStore} from './draft-store.mjs'
import {browserResearch} from './research.mjs'
import {draftPacket,checkPosting} from './packet.mjs'
import {isDeepStrictEqual} from 'node:util'
export async function draftForBrowser({post,applicant,contact,profile,job,signal,send,extra=[],requiredCredentials=[],research,readCompany,publicLinks=[],questions=[],fields=[],store=draftStore()}){
 signal.throwIfAborted()
 checkPosting(post,job)
 if(applicant.matches!==0||!applicant.email||applicant.email!==contact['Email address']||(!Number.isSafeInteger(+applicant.revision)||+applicant.revision<1)||
    !['name','contact','education','jobs','items','skills','interviewAnswers','learning'].every(k=>isDeepStrictEqual(profile[k],applicant.profile[k])))
   throw Error('Check posting and current profile before writing')
 if(research===undefined)research=await browserResearch({job,post,signal,read:readCompany,publicLinks})
 signal.throwIfAborted()
 const writing=await writeForBrowser({profile,job,signal,send,research,questions})
 signal.throwIfAborted()
 const out=await finalizeMaterials({profile,job,writing,extra,requiredCredentials,send,contact})
 signal.throwIfAborted()
 const materials={status:'draft',profileRevision:+applicant.revision,company:job.company,title:job.title,reqId:job.reqId,
   jobReqId:post.jobReqId,url:job.url,documents:out.documents,stages:out.stages}
 const browser=draftPacket(post,applicant,materials,contact,out.files)
 const draft={materials,browser,files:out.files,resume:out.resume,coverLetter:out.coverLetter,trace:writing.result.trace,research}
 const generated=questions.map(({label},i)=>({label,value:writing.result.answers[i]}))
 const draftId=await store.save({applicant,contact,job,post},draft,{fields:[...fields,...generated]})
 return {...draft,draftId}
}
