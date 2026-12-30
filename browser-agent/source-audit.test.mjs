import test from 'node:test'
import assert from 'node:assert/strict'
import {stage,protocol} from '../quality/hosted-strategy.mjs'
import {panelSpec} from './panel.mjs'
import {finishResume} from './writing.mjs'

const common={company:'Sample Company',title:'Analyst',duties:'Review and test sales reports.'}
const entry=(part,text,id)=>({part,text,records:[],passages:[{text,ids:id?[id]:[]}]})
const first=[{...entry('summary','Prepared reports.'),heading:'Reporting'},{...entry('letter','I would check the report.'),...common}]
const source='Reviewed store sales and reconciled weekly reports. '.repeat(6).trim()
function make(value=source){
 const records=[{id:'example',text:value,limits:[],employer:'Other',independent:false}]
 return {version:protocol,units:[...first,{...entry('experience',value,'example'),...common,records}]}
}
test('supplemental audit keeps a long original employment passage intact',()=>{
 const profile={items:[{id:'example',job:'one',text:source,limits:[]}],jobs:[{id:'one',name:'Other'}]}
 const job={...common,description:common.duties}
 const result={resume:'• '+source+'\nEDUCATION & CREDENTIALS',coverLetter:'I would check the report.',
  trace:{employmentWork:[{id:'example',text:source,audited:false}]}}
 const {units}=finishResume({profile,job,result})
 const input={version:protocol,units:[...first,...JSON.parse(JSON.stringify(units))]}
 assert.ok(source.length>260)
 assert.equal(input.units.at(-1).passages[0].text,source)
 const request=panelSpec({task:'package',persona:'audit',input},'audit')
 assert.equal(JSON.parse(JSON.parse(request.wire).input[1].content).units.at(-1).text,source)
})
test('only exact unchanged text qualifies, with matching record, source limit and audit intact',()=>{
 const audit=x=>stage('audit',x)
 for(const n of [260,261,3000])assert.doesNotThrow(()=>audit(make('a'.repeat(n))))
 assert.throws(()=>audit(make('b'.repeat(3001))))
 for(const change of [r=>r.id='other',r=>r.independent=true,r=>r.text='X'+source.slice(1)]){
  const input=make()
  change(input.units.at(-1).records[0])
  assert.throws(()=>audit(input))
 }
 const short=make('b'.repeat(260))
 short.units.at(-1).records[0].text=source
 assert.doesNotThrow(()=>audit(short))
})
