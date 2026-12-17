// Compile the isolated component beside this test in a scratch directory first.
// See the draft PR for a command using the existing TypeScript dependency.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const React = require('react')
const {renderToStaticMarkup} = require('react-dom/server')
const {default: Review, reviewItem} = require('./NetworkingBatchReview.js')

const contacts = Array.from({length: 11}, (_, i) => ({
  name: 'Example '+i, id: String(i), evidenceVersion:'v1',
  roles:[{key:'a',label:'Test A'}, {key:'b',label:'Test B'}]
}))
const props = {contacts, reviewText:()=>({blockers:[],warnings:[]}), suggest: () => ({text:'Hello', blockers:[], warnings:[]})}
const item = {id:'0', text:'Edited text', purpose:'A', roleKey:'b', ready:true}
const draft = {...item, basis:reviewItem(props,item).basis}
const render = (drafts, data = props) =>
  renderToStaticMarkup(React.createElement(Review,{...data,drafts,onChange:assert.fail}))

test('empty batch, ten-contact limit and corrupt batches', () => {
  assert.match(render([]), /0\/10/)
  const rows = contacts.map(({id}) => ({...draft,id}))
  assert.match(render(rows.slice(0,10)), /<select[^>]*disabled/)
  assert.match(render(rows), /role="alert"/)
  assert.match(render([draft,draft]), /role="alert"/)
})
test('existing text renders separately from suggestion', () => {
  assert.match(render([draft]), /Hello.*<textarea[^>]*>Edited text<\/textarea>/s)
  assert.equal(reviewItem(props,draft).ready,true)
})
test('no implicit role selection for applications or letters', () => {
  for (const purpose of ['A','C3']) {
    const missing = {...draft, purpose, roleKey:''}
    assert.match(render([missing]), /Choose a role/)
    assert.equal(reviewItem(props,missing).eligible,false)
  }
})
test('changed evidence, role or purpose invalidates ready state', () => {
  const changed = {...props,contacts:[{...contacts[0],evidenceVersion:'v2'}]}
  assert.equal(reviewItem(changed,draft).ready,false)
  assert.match(render([draft],changed), /Details changed/)
  assert.equal(reviewItem(props,{...draft,roleKey:'a'}).ready,false)
  assert.equal(reviewItem(props,{...draft,purpose:'B'}).ready,false)
})
test('missing, duplicate, reserved and blocked contacts fail closed', () => {
  for (const list of [[],[contacts[0],contacts[0]],[{...contacts[0], unavailable:'Open batch'}]])
    assert.equal(reviewItem({...props,contacts:list},draft).ready,false)
  const suggest = () => ({...props.suggest(), blockers:['Unconfirmed']})
  assert.equal(reviewItem({...props,suggest},draft).ready,false)
})
test('blank text and placeholders cannot be ready', () => {
  for (const text of ['   ','Hi [name]','Hello {{name}}'])
    assert.equal(reviewItem(props,{...draft,text}).ready,false)
})
test('review current edited text even when suggestion and evidence are unchanged',()=>{
  const data = {...props,reviewText:text=>({
    blockers:text.includes('TODO')?['Remove unfinished text.']:[],
    warnings:['Check timing.']
  })}
  const changed={...draft,text:'TODO'}
  assert.equal(reviewItem(data,changed).ready,false)
  assert.match(render([changed],data),/Remove unfinished text/)
  assert.match(render([changed],data),/Check timing/)
  assert.equal(reviewItem(data,draft).ready,true)
})
test('missing validation, blank evidence or malformed approval never restore ready status',()=>{
  assert.equal(reviewItem({...props,reviewText:undefined},draft).eligible,false)
  const empty={...props,contacts:[{...contacts[0],evidenceVersion:' '}]}
  assert.equal(reviewItem(empty,{...draft,basis:reviewItem(empty,draft).basis}).ready,false)
  assert.equal(reviewItem(props,{...draft,ready:'false'}).ready,false)
})
