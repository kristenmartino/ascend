import test from 'node:test'
import assert from 'node:assert/strict'
import {privateUsKey} from './private-us-key.mjs'
const auth = 'Are you legally authorized to work in the United States?'
const sponsor = 'Do you now, or will you in the future, require sponsorship for employment visa status (e.g., H-1B visa status, etc.) to work legally for our Company in the United States?'
test('recognize both prompts regardless of order or question number',()=>{
  for (const [input,key] of [[auth,'workUS'],[sponsor,'sponsorUS']]){
    for(const country of ['the United States','the U.S.','the US','USA','the United States of America']){
      assert.equal(privateUsKey('  7. '+input.replace('the United States',country)+' ✱'),key)
    }
  }
  assert.deepEqual([sponsor,auth].map(privateUsKey),['sponsorUS','workUS'])
})
test('same scope and direction',()=>{
  assert.equal(privateUsKey('Are you currently authorised to work in the U.S.?'),'workUS')
  assert.equal(privateUsKey('Do you have the legal right to work in the United States?'),'workUS')
  assert.equal(privateUsKey('Will you now or in the future need visa sponsorship to work in the US?'),'sponsorUS')
  assert.equal(privateUsKey('Do you require visa sponsorship in the United States now or in the future?'),'sponsorUS')
})
test('no inference from different countries, citizenship, other criteria or timing',()=>{
  for (const q of [null,{},7,'',auth.replace('authorized','unauthorized'),auth.replace('United States','United Kingdom'),
    auth.replace('the United States','Canada or the USA'),auth.replace('the United States','us'),
    auth.replace('authorized','authorized without restriction'),auth.replace('?', ' without sponsorship?'),
    'Are you a US citizen?','Are you authorized to work for any employer in the US?',
    'Do you require visa sponsorship?','Will you need sponsorship in the United States in the future?',
    'Do you now require sponsorship in the USA?', 'Are you on an H-1B visa?',
    sponsor.replace('United States','Canada'),sponsor.replace('require','not require'),
    sponsor.replace('etc.', 'OPT documentation'),sponsor+' '+auth,auth+' '+sponsor])
    assert.equal(privateUsKey(q),'',String(q))
})
