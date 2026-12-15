// Offline build tool. Keep the input directory and the generated file outside Git.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {checkProfile} from './tailor.mjs'
const args=process.argv.slice(2)
const carry=args.indexOf('--learning-from')
let prior
if(carry>=0){
  const [,previous]=args.splice(carry,2)
  if(!previous) throw Error('Supply the previous private profile after --learning-from.')
  prior=checkProfile(JSON.parse(fs.readFileSync(previous,'utf8')))
  if(!prior.learning) throw Error('The previous profile has no course records to carry forward.')
}
const [input,file,headerFile]=args
if(!input||!file||!file.endsWith('.json')||path.resolve(file).startsWith(process.cwd()+'/'))throw Error('Expected a KB directory and a new .json file outside this repo')
const read=name=>JSON.parse(fs.readFileSync(path.join(input,name+'.json'),'utf8'))
const master=read('master_profile'),person=master.profile.person,c=person.contact
const {accomplishments,bullet_variants}=read('accomplishments')
const roles=read('role_positioning').role_families.map(f=>({id:f.id,name:f.role_family,keywords:f.title_match_keywords,lead:f.lead_accomplishment_ids,support:f.supporting_accomplishment_ids,skills:f.key_skill_ids,targets:f.target_titles,theme:f.throughline,opening:f.approved_openings.find(x=>x.evidence_status==='Previously approved wording' && x.summary && !/^.*(?:%|SAFe|\d+\+)/i.test(x.summary))?.summary}))
const jobs=read('employment_history').employment.filter(x=>x.start && x.titles[0].status!=='Conflicting evidence').map(x=>({id:x.id,name:x.organization,title:x.titles[0].title,start:x.start,end:x.end}))
const items=[]
for(const a of accomplishments){
  if(a.evidence_status!=='Confirmed'||!a.primary_bullet_variant_id) continue
  const b=bullet_variants.find(b=>b.id===a.primary_bullet_variant_id)
  if(!b||b.accomplishment_id!==a.id||!jobs.some(j=>j.id===a.employment_id))throw Error('Broken link '+a.id)
  if(b.wording_lifecycle!=='approved'||b.evidence_status!=='Previously approved wording'||b.flags.length||items.some(x=>x.text===b.text))continue
  items.push({id:a.id,variant:b.id,job:a.employment_id,text:b.text,topics:a.themes,
    limits:a.do_not_claim,contribution:a.contribution_type,others:a.others_contribution,
    scopes:a.outcomes.map(o=>o.scope).filter(Boolean),source:b.sources[0]})
}
const retained=jobs.filter(j=>items.some(x=>x.job===j.id))
const skillList=read('skills_inventory').skills.filter(x=>x.evidence_status==='Confirmed')
const skills=skillList.map(x=>({id:x.id,label:x.name,basis:x.primary_basis,links:[...x.professional_evidence,...x.portfolio_evidence]}))
const edu=master.education.filter(x=>x.evidence_status==='Confirmed'&&/^EDU-(UTD|BUCKNELL)/.test(x.id)).map(x=>x.resume_label)
const certs=master.certifications.filter(x=>x.evidence_status==='Confirmed'&&x.id==='CERT-PSPO-II').map(x=>x.issuer+' | '+x.name)
const phone=headerFile?fs.readFileSync(headerFile,'utf8').match(/\b\d{3}[.-]\d{3}[.-]\d{4}\b/)?.[0]:null
const contact=[person.preferred_resume_name,[person.location,phone,c.email_direct_applications].filter(Boolean).join('  |  '),[c.linkedin,c.github,c.portfolio].map(x=>x.replace(/^https?:\/\//,'').replace(/\/$/,'')).join('  |  ')].join('\n')
const data={name:person.display_name,contact,education:edu.concat(certs),roles,jobs:retained,items,skills,date:master.source_snapshot_date}
// A historical snapshot can predate newer verified credentials. Reuse only
// the reviewed learning block, never the other profile's contact or job data.
if(prior){
  if(prior.name!==data.name)throw Error('The course records belong to a different profile.')
  data.learning=prior.learning
  data.education=[...new Set([...data.education,...data.learning.credentials.map(c=>c.label)])]
  if(data.learning.updatedOn>data.date)data.date=data.learning.updatedOn
}
if(!edu.length||!c.email_direct_applications||!items.length||!roles.length||new Set(items.map(x=>x.id)).size!==items.length)throw Error('Incomplete data')
const version=createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0,12)
const encoded=JSON.stringify(checkProfile({...data,version}),null,2)
fs.writeFileSync(file,encoded,{mode:0o600,flag:'wx'})
console.log({version,bytes:Buffer.byteLength(encoded),roles:roles.length,bullets:items.length,employment:retained.length,skills:skills.length,education:edu.length,hasPhone:!!phone})
