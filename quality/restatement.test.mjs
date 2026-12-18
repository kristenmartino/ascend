import test from 'node:test'
import assert from 'node:assert/strict'
import {checkPassage} from './factual.mjs'
import {workshop} from './desktop.mjs'
import {prepare} from './package.mjs'
import {sampleProfile,sampleJobs} from '../sample-data.mjs'
import {approvedRestatement} from './restore.mjs'

const check=(e,line,jobs=[])=>checkPassage({profile:{jobs},evidence:[{id:'s',job:'one',...e}]},line,['s']).issues

test('preserve two distinct excluded actions, never manufacture a denial from missing evidence',()=>{
  const e={text:'I entered fee changes in the register using a worksheet supplied by the office.',
    limits:['I did not select the new fees.','I did not create the worksheet.']}
  const good='I neither chose the fees nor created the worksheet.'
  assert.deepEqual(check(e,good),[])
  for(const limits of [e.limits.slice(1),['No record of selecting the new fees.',e.limits[1]]])
    assert.ok(check({...e,limits},good).length)
  assert.ok(check(e,good.replace('worksheet','register')).length)
})

test('joining a publication credit to an access restriction cannot reverse the restriction',()=>{
  const e={text:'I compiled a weekly newsletter of regional results during a four-month placement and sent it to an editor.',
    limits:['The editor published an extract.','I had no publishing access during the placement.']}
  const good='I compiled a weekly newsletter for four months. The editor published an extract, and I had no publishing access during the placement.'
  assert.deepEqual(check(e,good),[])
  for(const line of [good.replace('no publishing','publishing'),good.replace('four months','five months'),
    good.replace('The editor','I'),good+' I increased sales by 40%.'])
    assert.ok(check(e,line).length,line)
})

test('counts, coverage, recipients and exceptions must follow the same source',()=>{
  const pairs=[
    ['I reviewed entries and rated the written reports against a rubric.',
      ['I rated 18 reports.','I did not score the exhibits.','The panel did not disclose its choices to me.'],
      'I rated 18 written reports, not the exhibits, and the panel did not tell me its choices.','18','19'],
    ['I checked index cards and noted the year stated on each record card.',
      ['I did not independently verify the stated years.','I identified no missing year entries in the cards I handled.'],
      'I found a year entry on every record card I handled, but I did not independently verify the years.','did not','did'],
    ['I compared the wind forecasts against sensor readings at four coastal stations during daylight hours.',
      ['I found no discrepancies in the readings I compared.'],
      'I found no discrepancies between the forecasts and the daylight readings I compared at four coastal stations.','daylight','overnight'],
    ['I compared light levels in three study rooms on weekends. I found no readings above the center\'s limit in the two smaller rooms. The largest room had one reading above it.',
      ['Only weekend readings were assessed.'],
      "In my weekend checks, neither smaller study room exceeded the center's limit, and the largest exceeded it once.",'once','twice'],
    ['I translated every audio interview conducted in the western region during May. I also translated some but not all May interviews from the eastern region.',
      [],"I translated all of the western region's May audio interviews and only a subset of the eastern region's May interviews.",'western','eastern']
  ]
  for(const [text,limits,good,from,to] of pairs){
    assert.deepEqual(check({text,limits},good),[],good)
    assert.ok(check({text,limits},good.replace(from,to)).length,good)
  }
})

const source={text:'I authorized replacement of damaged transit permits costing less than 20 dollars each. I referred permits costing 20 dollars or more to the service manager for approval.',
  limits:['The threshold applied to each permit individually.','I could not approve a replacement costing exactly 20 dollars.']}
const summary='I approved individual permit replacements below 20 dollars and referred replacements at or above 20 dollars to the service manager.'

test('the draft can restore complete scope but cannot change a threshold or accept an appended assertion',()=>{
  assert.equal(approvedRestatement(source,summary),source.text)
  for(const bad of [summary.replace('below','up to'),summary.replace('20','21'),summary+' I approved exceptions.'])
    assert.equal(approvedRestatement(source,bad),undefined)
})

test('a source restoration is visible, stays unsaved and must pass the final audit and length check',async()=>{
  const ctx=prepare({profile:structuredClone(sampleProfile),job:sampleJobs[0],questions:[{label:'Describe the scope of your approval process.',limit:350}]})
  const e=ctx.evidence[0]
  Object.assign(e,source)
  ctx.profile.items.find(i=>i.id===e.id).text=e.text
  const draft={resume:'• '+source.text,coverLetter:source.text,answers:[summary],notes:{letterIds:[e.id],answerIds:[[e.id]],gaps:[]}}
  const run=supported=>workshop(ctx,{write:()=>draft,critique:()=>'Keep the restriction.',revise:()=>draft,
    audit:packet=>{
      assert.equal(packet.passages[1].text,source.text)
      return packet.passages.map(({part})=>({part,supported,complete:true,reason:'Checked against the source.',
        citations:[{id:e.id,quote:source.text}]}))
    }})
  const result=await run(true)
  assert.deepEqual(result.restored,['answer 1'])
  assert.deepEqual(result.draft.answers,[source.text])
  assert.deepEqual(draft.answers,[summary])
  assert.equal((await run(false)).draft,null)
  ctx.strategy.questions[0].limit=summary.length
  assert.equal((await run(true)).draft,null)
})

test('a possible date interval is replaced by the dated source, never a speculative interval',()=>{
  const e={text:'I completed a dry run of the season pass exchange on Monday. The ticket desk opened the exchange to guests on Thursday.',
    limits:['I participated only in the dry run.','No guest used the exchange in that dry run.']}
  const draft='Three days before the ticket desk opened the exchange to guests, I tested the season pass exchange without guests.'
  assert.equal(approvedRestatement(e,draft),e.text)
  assert.equal(approvedRestatement(e,draft.replace('before','after')),undefined)
  assert.equal(approvedRestatement(e,draft.replace('Three','Five')),undefined)
})

test('a staffing period cannot extend authority, and a trend belongs to its observer',()=>{
  const duty={text:'I covered the manager’s booking desk from noon until five, but my authority to issue credit notices ended at three when the finance lead took over that duty.',
    limits:['I staffed the booking desk from noon to 5 p.m.','My notice authority expired at 3 p.m.']}
  const when='At 2:10 p.m. I was still authorized to issue credit notices from the booking desk.'
  assert.equal(approvedRestatement(duty,when),duty.text)
  for(const time of ['3:00','3:10','4:00','2:65'])assert.equal(approvedRestatement(duty,when.replace('2:10',time)),undefined)
  const counts={text:'I reviewed studio bookings for a campus pilot. The pilot team measured a fall in missed bookings from 19 per day to 14 per day.',
    limits:['The figures were counts, not percentages.','I did not measure a change in the number of members.']}
  const measured='I reviewed studio bookings. The team recorded five fewer missed bookings per day, with no change in membership measured by me.'
  assert.equal(approvedRestatement(counts,measured),counts.text+' '+counts.limits[1])
  for(const bad of [measured.replace('five','six'),measured.replace('team','manager'),measured.replace(' measured by me','')])
    assert.equal(approvedRestatement(counts,bad),undefined)
})
