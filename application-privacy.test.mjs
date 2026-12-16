import test from 'node:test'
import assert from 'node:assert/strict'
import {chat,documents,screeningContext,stageChanges} from './application-chat.mjs'

const job={company:'Example',title:'Payments manager',descriptionKind:'full',description:'Own billing.',
  resume:'ALEX EXAMPLE\n2025550101\nEXPERIENCE\n• Improved provider migrations.',
  coverLetter:'Dear team,\nI support payment providers.\nBest,\nAlex Example',
  answers:'Salary expectations\n$123451\nSponsorship: yes',
  versions:[{number:1,resume:'ALEX EXAMPLE\nEXPERIENCE\n• Tested a billing release.',
    coverLetter:'I work in billing.\nKind regards,\nAlex Example',answers:'Expected pay: $137552'}]}
test('chat protects signatures and free-form answers across current, historical and follow-up context',async()=>{
  const questions=screeningContext({questions:[{kind:'text',label:'Describe a project'},{kind:'text',label:'Salary expectations'}],answers:['Led reporting','$147663']})
  const turns=[{request:'Try again',feedback:'Example',changes:[{after:'Call 2025550102',decision:'rejected'}]}]
  let body
  const model={create:async()=>({destroy(){},prompt:async raw=>{body=raw;return '{"feedback":"Discussed"}'}})}
  await chat({job,questions,turns,request:'Review my application',model,signal:new AbortController().signal,progress(){}})
  assert.match(body,/Tested a billing release/)
  assert.match(body,/Led reporting/)
  assert.doesNotMatch(body,/Alex Example|123451|137552|147663|202555010|Sponsorship/i)
  const rows=documents(job)
  assert(!rows.some(r=>/Best,|Alex Example/i.test(r.text)))
  const letter=rows.find(r=>r.text.startsWith('I support'))
  assert.throws(()=>stageChanges(job,rows,[{id:letter.id,after:'Please call 2025550103.'}]))
  assert(stageChanges(job,rows,[{id:letter.id,after:'I support billing.'}]).coverLetter.endsWith('Best,\nAlex Example'))
})
