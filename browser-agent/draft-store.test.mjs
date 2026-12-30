import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readdir,writeFile,stat,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {draftStore} from './draft-store.mjs'
import {storedPreparation} from './preparation.mjs'
import {hash} from '../review/material.mjs'

const bytes=Buffer.from('%PDF-1.7 fixture')
const resume={name:'Resume.pdf',sha256:hash(bytes),bytes:bytes.length}
const email='applicant@example.invalid'
const job={url:'https://example.invalid/jobs/7',title:'Analyst',company:'Example',description:'Review claims.'}
const applicant={revision:2,email,profile:{contact:email},matches:0}
const ctx={applicant,job,post:{...job,externalUrl:job.url},contact:{'Email address':email}}
const bundle={materials:{...job,status:'draft',documents:{resume},profileRevision:2},files:{[resume.name]:bytes}}
const fields=[{label:'Preferred contact',value:'Email'}]
const scope={purpose:'draft',mode:'login',applicant:'member',account:'ref',portal:'https://example.invalid',tenant:'test',
 approved:true,posting:job.url,title:job.title,mailbox:email,expires:Date.now()+60000}
async function host(t){
 const dir=await mkdtemp(join(tmpdir(),'ascend-draft-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 return dir
}
test('versions reopen on a fresh host process without any employer session or past authority',async t=>{
 const dir=await host(t),store=draftStore(dir)
 const [id,again]=await Promise.all([1,2].map(()=>store.save(ctx,{...bundle,scope,password:'no'},{fields})))
 assert.equal(id,again)
 const next=await store.save(ctx,bundle,{fields:[{...fields[0],value:'Phone'}]})
 assert.notEqual(id,next)
 const second=draftStore(dir)
 const saved=await second.restore(ctx,id)
 assert.deepEqual(saved.bundle.files,bundle.files)
 assert.deepEqual(saved.answers,fields)
 assert.equal(saved.status,'draft')
 assert(!JSON.stringify(saved).includes('approved'))
 assert.equal((await second.list(ctx)).length,2)
 assert.equal((await second.restore(ctx,next)).answers[0].value,'Phone')
 await assert.rejects(storedPreparation({...ctx,draftId:id,scope:{...scope,approved:false}},second))
 await assert.rejects(storedPreparation({...ctx,draftId:id,scope:{...scope,expires:1}},second))
 await assert.rejects(storedPreparation({...ctx,draftId:id,bundle,scope},second))
})
test('old documents remain readable for review but changed inputs, duplicates or a closed job cannot bind',async t=>{
 const store=draftStore(await host(t)),id=await store.save(ctx,bundle)
 for(const change of [{revision:3},{profile:{contact:email,edited:true}},{matches:1}]){
  const stale={...ctx,applicant:{...applicant,...change}}
  assert.equal((await store.load(stale,id)).id,id)
  await assert.rejects(store.restore(stale,id))
 }
 await assert.rejects(store.restore({...ctx,post:{...ctx.post,canApply:false}},id))
 await assert.rejects(store.restore({...ctx,job:{...job,description:'A different job.'}},id))
 const other='other@example.invalid'
 await assert.rejects(store.load({...ctx,applicant:{...applicant,email:other,profile:{contact:other}}},id))
 await assert.rejects(store.load({...ctx,job:{...job,url:job.url+'1'}},id))
})
test('private storage rejects altered bytes and login controls',async t=>{
 const root=await host(t),store=draftStore(root)
 await assert.rejects(store.save(ctx,bundle,{fields:[{label:'Login password',value:'no'}]}))
 await assert.rejects(store.save(ctx,bundle,{review:'Your verification code is ...'}))
 const id=await store.save(ctx,bundle)
 const file=join(root,(await readdir(root))[0],id+'.json')
 assert.equal((await stat(file)).mode&0o777,0o600)
 await writeFile(file,'{}')
 await assert.rejects(store.restore(ctx,id))
 await assert.rejects(store.load(ctx,'../../elsewhere'))
})
