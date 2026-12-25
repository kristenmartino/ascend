import test from 'node:test'
import assert from 'node:assert/strict'
import {publicAsset,matchingQuestions,inspectHeldBoard} from './supervised-inspection.mjs'
import {reviewedQuestions} from './greenhouse-menus.mjs'

test('Blank review accepts only cookieless static board assets without query strings',()=>{
  const origin='https://job-boards.cdn.greenhouse.io'
  for(const suffix of ['/assets/chunk-a1.js','/static/page.css','/en/form.json'])
    assert.equal(publicAsset(origin+suffix),true)
  for(const suffix of ['/board','/asset.js?x=a','/file.json#extra','/asset.html','/a/../b.css',
    '/image.png','/upload','.example.invalid/a.js','/file%20name.js',':443/script.js']){
    assert.equal(publicAsset(origin+suffix),false)
  }
  assert.equal(publicAsset('https://boards.greenhouse.io/confirmation.json'),false)
  assert.equal(publicAsset('not a URL'),false)
})
test('No blank match on changed, blocked, personal or partial question sets',()=>{
  const q=Array.from({length:6},()=>({blocked:false,personal:false}))
  const ok={screen:true,digest:reviewedQuestions,questions:q}
  assert.equal(matchingQuestions(ok),true)
  for(const change of [{screen:false},{digest:'changed'},{blocked:'held'},{questions:q.slice(1)},
    {reason:'unavailable'},{questions:[...q.slice(1),{personal:true}]},{questions:[...q.slice(1),{blocked:true}]}])
    assert.equal(matchingQuestions({...ok,...change}),false)
})
test('Review rejects another board or additional fields before opening a browser',async()=>{
  const row={company:'Example',title:'Analyst',url:'https://job-boards.greenhouse.io/example/jobs/123',reqId:'1'}
  for(const input of [null,{},row,{...row,answers:[]},{...row,email:'applicant@example.invalid'}])
    assert.equal(await inspectHeldBoard(input),'changed')
})
