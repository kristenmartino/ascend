import test from 'node:test'
import assert from 'node:assert/strict'
import {prepare} from './package.mjs'
import {checkPassage} from './factual.mjs'
import {sampleJobs,sampleProfile} from '../sample-data.mjs'

const ctx=prepare({profile:sampleProfile,job:sampleJobs[0]})
ctx.evidence.find(e=>e.id==='report').text='Built a test dashboard using synthetic data.'
const check=s=>checkPassage(ctx,s,['report']).issues
const proposal='I would recommend that the team wait to compare stores until I can verify that both reports follow the same rule after a refresh.'

test('a proposed check before a comparison is not a statement about past work',()=>{
  assert.deepEqual(check(proposal),[])
  assert.deepEqual(check(proposal.replace('I would','I’d').replace('verify','confirm')),[])
  assert.deepEqual(check(proposal+' I increased sales by 25%.'),[2])
})
test('a conditional recommendation cannot excuse an extra claim, authority or result',()=>{
  for(const phrase of [
    proposal.replace('would recommend','recommended'),
    proposal.replace('I can verify','I verified'),
    proposal.replace('I can verify','I can certify'),
    proposal.replace('I can verify','I alone can verify'),
    proposal.replace('that the team','that my former team'),
    proposal.replace('both reports','all 35 reports'),
    proposal.replace('both reports','our production reports'),
    proposal.replace('follow the same rule','increased sales by 25%'),
    proposal.replace('a refresh.','a refresh because I built them for 35 stores.'),
    'I can verify that both reports follow the same rule after a refresh.'
  ])assert.deepEqual(check(phrase),[1],phrase)
})
