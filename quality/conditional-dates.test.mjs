import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleProfile,sampleJobs} from '../sample-data.mjs'
import {prepare} from './package.mjs'
import {checkPassage} from './factual.mjs'
import {workshop} from './desktop.mjs'
const ctx=prepare({profile:sampleProfile,job:sampleJobs[0]})
const question='I would ask the people who maintain each tracker which month they would count a sale in if the order date is April 30 and the invoice date is May 1.'
const check=line=>checkPassage(ctx,line,['report']).issues

test('conditional example dates stay proposals while actual dates and outcomes need evidence',()=>{
  assert.deepEqual(check(question),[])
  assert.deepEqual(check(question.replace('April 30','December 31').replace('May 1','January 1')),[])
  for(const invalid of [question.replace('would ask','asked'),question.replace('each tracker','all 47 trackers'),
    question.replace('April 30','April 31'),question.replace('May 1','May 1, 2024'),
    question.replace('which month','who approved 12 reports and which month'),question.replace('if the','because the'),
    question.replace('if the','if our'),question.replace('April 30','April 30 when I built it'),
    question.replace('May 1.','May 1 and sales increased by 15%.')]){
    assert.ok(check(invalid).length,invalid)
  }
  assert.deepEqual(check(question+' I increased sales by 15%.'),[2])
})
test('conditional dates still face the independent factual review',async()=>{
  const draft={resume:'[CONTACT]\n• '+sampleProfile.items[0].text,coverLetter:'Dear team,\nI built internal reports.\n'+question+'\n[NAME]',
    answers:[],notes:{letterIds:['report'],answerIds:[],gaps:[]}}
  let seen=0
  const result=await workshop(ctx,{write:()=>draft,critique:()=>'Check the example.',revise:()=>draft,
    audit:packet=>{
      seen++
      assert.ok(packet.passages[0].text.includes(question))
      return [{part:'letter',supported:false,complete:true,reason:'Check the dates.',citations:[]}]
    }})
  assert.equal(seen,1)
  assert.equal(result.draft,null)
})
