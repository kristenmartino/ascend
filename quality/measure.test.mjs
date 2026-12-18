import test from 'node:test'
import assert from 'node:assert/strict'
import {equivalentMeasure} from './measure.mjs'

function prove(text,limits,claim,...changes){
  assert.equal(equivalentMeasure({text,limits},claim),true,claim)
  for(const [from,to] of [...changes,['.',' and secured funding.']]){
    const edited=claim.replace(from,to)
    assert.notEqual(edited,claim)
    assert.equal(equivalentMeasure({text,limits},edited),false,edited)
  }
  assert.equal(equivalentMeasure({text,limits:[...limits,'Quantities and dates are approximate.']},claim),false)
  assert.equal(equivalentMeasure({text:text+' I only observed.',limits},claim),false)
}

test('keep the per-period ceiling or floor distinct from a total',()=>{
  prove('I processed at most 12 orders per day during a six-day assignment at a warehouse.',[],
    'Across six days at the warehouse, I processed no more than 12 orders in any one day.',
    ['more','fewer'],['no more than','fewer than'],['in any one day','in total'],['12','11'])
  prove('I recorded at least 30 visits per week during a four-week assignment at a clinic.',[],
    'Across four weeks at the clinic, I recorded no fewer than 30 visits in any one week.',
    ['four','six'],['visits','clients'],['any one week','any one month'])
})

test('require exact units and an explicit packaging exclusion',()=>{
  const source='I weighed each of the three bags of rice delivered to the stock room. Each bag weighed exactly 1.025 kilograms.'
  const claim='Excluding the cartons, I measured each of three rice bags at 1025 grams.'
  prove(source,['The bags were weighed without their shipping cartons.'],claim,
    ['each of ',''],['1025','1020'],['bags','cartons'],['Excluding','Including'])
  assert.equal(equivalentMeasure({text:source},claim),false)
  assert.equal(equivalentMeasure({text:source.replace('rice','damaged rice'),limits:['The bags were weighed without their shipping cartons.']},claim),false)
})

test('budget difference retains approving party, currency and year',()=>{
  prove('I prepared an annual staffing budget of 20000 euros for a museum. The council approved a revised budget of 22015 euros.',
    ['Both figures are annual amounts.'],
    "My annual staffing proposal for the museum was 2015 euros lower than the council's approved annual budget.",
    ['lower','higher'],['2015','2105'],['euros','pounds'],['council','museum'],['approved annual budget','actual expenditure'])
})

test('preserve the denominator, statistic, event ordering and attribution',()=>{
  prove('I logged 60 orders across three outlets. Of those orders, 30 resulted in refunds.',[],
    'I logged three outlets with refunds on half of the 60 orders.',
    ['half','one quarter'],['orders','customers'],['60','30'])
  prove('I tracked a fall in the mean duration from 110 minutes to 50 minutes after the calendar changed.',[],
    'After the calendar changed, I recorded a 1-hour reduction in the mean duration.',
    ['After','Because'],['mean','median'],['1-hour','1-minute'],['recorded','delivered'])
  prove('I supervised a crew during the installation of five outdoor cameras. A vendor supervised the installation of three indoor cameras.',[],
    'Of the eight cameras installed, I supervised the crew for the five outside while a vendor supervised the three inside.',
    ['eight','seven'],['outside','inside'],['vendor','colleague'],['five','three'])
})

test('month totals require full contiguous appointments',()=>{
  const source='I worked as a floor assistant from March through May and as a floor trainer from June through July of the same year.'
  const claim='I spent three months as a floor assistant before moving into a two-month training role at the floor.'
  const limits=['Both appointments covered the full months listed.']
  prove(source,limits,claim,['three','four'],['two-month','three-month'],['before','while'])
  assert.equal(equivalentMeasure({text:source},claim),false)
  assert.equal(equivalentMeasure({text:source.replace('June','May'),limits},claim),false)
})

test('calendar intervals preserve additive duties and decisions, including leap years',()=>{
  const source='I started reviewing reports on 28 February 2024. On 1 March 2024 I also began recording defects.'
  const claim='Two days after I began reviewing reports on 28 February 2024, I added defect tracking to my duties.'
  prove(source,[],claim,['after','before'],['added','substituted'],['Two days','Three days'])
  for(const date of ['28 February 2023','31 February 2024','28 Unknown 2024'])
    assert.equal(equivalentMeasure({text:source.replace('28 February 2024',date)},claim.replace('28 February 2024',date)),false)
  prove('I was invited to attend an optional security workshop on 5 May. I declined that invitation and attended the repeat workshop on 19 May.',[],
    'I declined the 5 May security workshop and attended the repeat session two weeks later.',
    ['declined','attended'],['attended','led'],['two weeks','a week'])
  const sent='I sent an unsigned contract to the reviewer on 10 June. On 13 June the reviewer confirmed receipt and asked for more time.'
  const reply='Three days after I forwarded the unsigned contract, the reviewer acknowledged receipt on 13 June and requested more time without giving a decision.'
  prove(sent,['No approval or refusal had been communicated by 13 June.'],reply,
    ['Three','Five'],['unsigned','signed'],['acknowledged receipt','approved it'])
  assert.equal(equivalentMeasure({text:sent},reply),false)
})

test('file fractions retain the selector, population, reviewed count and follow-up count',async()=>{
  const {checkPassage}=await import('./factual.mjs')
  const text='I reviewed 32 invoice entries selected by the controller from a file of 160. I requested documentation for six of the entries I reviewed.'
  const limits=['The controller chose the sample.','I reviewed no other entries in the file.','I did not determine that any invoice was invalid.']
  const good="I examined the controller's sample of one fifth of the 160 entries and requested supporting documents for six of them."
  const issues=draft=>checkPassage({profile:{jobs:[]},evidence:[{id:'a',text,limits}]},draft,['a']).issues
  assert.deepEqual(issues(good),[])
  prove(text,limits,good,['fifth','fourth'],['controller','manager'],['160','161'],['six','seven'],
    ["examined the controller's sample",'selected and examined a sample'],['entries','invoices'])
  for(const draft of [good.replace('fifth','fourth'),good.replace('controller','manager'),
    good.replace('six','seven'),good.replace('160','161'),good.replace("examined the controller's sample",'selected and examined a sample')])
    assert.ok(issues(draft).length,draft)
  assert.equal(equivalentMeasure({text,limits:limits.slice(1)},good),false)
  assert.equal(equivalentMeasure({text:text.replace('32','31'),limits},good),false)
})
