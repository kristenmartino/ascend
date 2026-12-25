// Run from a combined checkout with #67, #73, #75, #77, #79 and #80.
// Explicit opt-in: this branch by itself contains only the recovery test.
import {mkdtempSync,copyFileSync,rmSync,existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const root=fileURLToPath(new URL('../',import.meta.url))
const modules=['daily','references','templates','ranking','followups']
const suites=modules.map(k=>'networking-'+k+'.test.mjs')
for(const name of ['NetworkingBatchReview.tsx','networking-review.test.cjs',...suites]){
  if(!existsSync(join(root,name))) throw Error('Assemble the six networking drafts first. Missing '+name)
}
const scratch=mkdtempSync(join(root,'.network-replay-'))
const run=(...args)=>execFileSync(process.execPath,args,{cwd:root,stdio:'inherit'})
try {
  run('node_modules/typescript/bin/tsc','--ignoreConfig','NetworkingBatchReview.tsx',
    '--jsx','react-jsx','--target','es2020','--module','commonjs','--strict','--skipLibCheck','--outDir',scratch)
  const compiledTest=join(scratch,'networking-review.test.cjs')
  copyFileSync(join(root,'networking-review.test.cjs'),compiledTest)
  run('--test',...suites,compiledTest,'tests/networking-recovery.test.mjs')
  const {reviewItem}=await import(pathToFileURL(join(scratch,'NetworkingBatchReview.js')))
  await replay(reviewItem)
} finally {
  rmSync(scratch,{recursive:true,force:true})
}

async function replay(reviewItem){
  const {networkingDay}=await import('../networking-daily.mjs')
  const {referenceCandidates}=await import('../networking-references.mjs')
  const {renderNetworkingDraft,reviewDraftText}=await import('../networking-templates.mjs')
  const {outreachReport}=await import('../networking-followups.mjs')
  const {insights}=await import('../career.mjs')
  const today='2026-12-16',ownerKey='o',revision='v',scope={ownerKey,contactKey:'p',revision}
  const role={key:'r',employerKey:'e',priority:80,active:true,application:'confirmed',evidence:{ref:'x',roleKey:'r',employerKey:'e'},deadline:'2027-01-15',letterRequired:true,requirementRef:'q'}
  const p={ownerKey,key:'p',strength:'Strong tie',employerKey:'e',verified:true,verifiedOn:today,
   witness:{...scope,verified:true,ref:'work',firsthand:true,skillKeys:['bi']},
   permission:{...scope,purpose:'C2',state:'granted',roleKey:'r',employerKey:'e',grantedOn:'2026-12-01',expiresOn:'2027-02-01',ref:'ref'},
   dailyClearance:{...scope,checkedOn:today,state:'clear',purpose:'daily'}}
  const request={today,ownerKey,revision,contacts:[p],roles:[role],minutes:10,skillKeys:['bi'],role}
  for(const purpose of ['A','B','C1','C2','C3']){
   p.clearance={...p.dailyClearance,purpose,roleKey:'r',employerKey:'e'}
   if(purpose==='C2')p.permission={...scope,purpose,state:'never-requested'}
   if(purpose==='C3')p.permission={...scope,purpose:'C2',state:'granted',roleKey:'r',employerKey:'e',grantedOn:'2026-12-01',expiresOn:'2027-02-01',ref:'ref'}
   role.application=purpose==='B'?'prospect':'confirmed'
   role.evidence=purpose==='B'?undefined:{ref:'x',roleKey:'r',employerKey:'e'}
   const row=purpose.startsWith('C')?referenceCandidates({...request,purpose}).candidates[0]:networkingDay(request).reviews[0]
   assert.equal(row.contactKey,'p')
   const contact={id:row.contactKey,name:'Jo',evidenceVersion:revision,roles:[{key:'r',label:'BI'}]}
   const props={contacts:[contact],reviewText:text=>reviewDraftText(text,{today}),suggest:(_,purpose,roleKey)=>renderNetworkingDraft({today,purpose,roleKey,firstName:'Jo',context:'our dashboard',active:true,confirmed:role.application==='confirmed',verified:true,verifiedOn:today,company:'Example',roleTitle:'BI Analyst',deadline:role.deadline})}
   const draft={id:'p',purpose,roleKey:['A','C3'].includes(purpose)?'r':'',text:'',basis:'',ready:true}
   const suggestion=reviewItem(props,draft)
   draft.text=suggestion.result.text
   draft.basis=suggestion.basis
   assert.ok(reviewItem(props,draft).ready,purpose)
   for(const text of ['Hi <name>', 'TODO', 'Hi {name}', 'Hi []']){
     assert.equal(reviewItem(props,{...draft,text}).ready,false)
   }
   const later={...props,reviewText:text=>reviewDraftText(text,{today:'2027-02-01'})}
   assert.equal(reviewItem(later,{...draft,text:'Happy holidays!'}).ready,false)
   contact.evidenceVersion='new'
   assert.ok(!reviewItem(props,draft).ready)
   const e={ownerKey,purpose,contactKey:'p',date:today,id:'s',type:'Sent'}
   const events=[e,{...e,id:'again'},{...e,id:'reply',type:'Reply',sendId:'s'}]
   const legacy=insights([],[{logs:events}])
   const r=outreachReport({ownerKey,today,events})
   assert.equal(legacy.sent,r.contacts.denominator)
   assert.equal(legacy.replies,r.contacts.numerator)
   assert.deepEqual(r.messages,{numerator:1,denominator:2,rate:0.5})
   assert.equal(r.reminders[0].sendId,'again')
   console.log(purpose,'passed')
  }
  p.permission.state='pending'
  assert.equal(networkingDay(request).reviews.length,0)
  assert.equal(referenceCandidates({...request,purpose:'C3'}).candidates.length,0)
}
