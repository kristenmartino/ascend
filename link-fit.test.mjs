import test from 'node:test'
import assert from 'node:assert/strict'
import {rank} from './ranking.mjs'
import {defaultCriteria,linkFit} from './link-fit.mjs'

const job=Object.freeze({
  title:'Sr. Business Intelligence Developer',
  description:'Use SQL, PowerBI and Python. 4–6 years of relevant experience.',
  location:'Remote · United States',pay:'$105,000–$135,000/year'
})

test('job links explain all five ratings and keep workspace weighting independent',()=>{
  const result=linkFit(job)
  assert.deepEqual(result,linkFit({...job},JSON.parse(JSON.stringify(defaultCriteria))))
  assert.deepEqual(result.ratings,{skills:85,experience:50,interest:100,location:100,compensation:50})
  assert.deepEqual(Object.keys(result.reasons),Object.keys(result.ratings))
  assert.ok(Object.values(result.reasons).every(text=>typeof text==='string'&&text.length))
  assert.match(result.reasons.skills,/SQL.*Python.*Power BI/)
  const unrelated=linkFit({title:'Chef',description:'Bake bread',location:'Portland, OR'})
  assert.ok(rank(result.ratings).score>rank(unrelated.ratings).score)
  assert.equal(rank(result.ratings,{skills:1}).score,85)
  assert.equal(rank(result.ratings,{interest:1}).score,100)
})

test('empty criteria and missing evidence stay neutral',()=>{
  const neutral={skills:50,experience:50,interest:50,location:50,compensation:50}
  assert.deepEqual(linkFit(job,{skills:'',titles:'',locations:''}).ratings,neutral)
  assert.deepEqual(linkFit({},{years:4,minSalary:110000}).ratings,neutral)
})

test('whole phrases, aliases and repeated skills do not inflate a count or leak into other signals',()=>{
  const criteria={skills:'Power BI, powerbi, C++, R, SQL',titles:'BI Developer, SWE'}
  const other={title:'Buyer',description:'R&D, BI Developer, NoSQL and C#. Work remotely.'}
  const r=linkFit(other,criteria)
  assert.equal(r.ratings.skills,15)
  assert.equal(r.ratings.interest,20)
  assert.equal(r.ratings.location,50)
  const title='Senior Power BI Developer'
  const repeated=linkFit({title,description:'powerbi Power-BI POWER BI'},criteria)
  assert.equal(repeated.ratings.skills,55)
  assert.equal(repeated.ratings.interest,100)
  assert.equal(linkFit({title:'Software Engineer',description:'C++ R SQL PowerBI'},criteria).ratings.skills,100)
  assert.equal(linkFit({title:'Junior SWE'}).ratings.interest,100)
  assert.equal(linkFit({title:'Analyst, Business Intelligence'}).ratings.interest,85)
  assert.equal(linkFit({title:'Restaurant Manager'}).ratings.interest,20)
  assert.equal(linkFit({description:'Excel in sales. React to vendor requests.'}).ratings.skills,15)
  assert.equal(linkFit({description:'Artificial intelligence'},{skills:'AI'}).ratings.skills,100)
})

test('remote restrictions are uncertain unless the posting matches the selected geography',()=>{
  const rate=location=>linkFit({location}).ratings.location
  assert.equal(rate('US – Remote'),100)
  assert.equal(rate('Remote (U.S. only)'),100)
  assert.equal(rate('Boca Raton, FL · hybrid'),100)
  assert.equal(rate('Remote'),50)
  assert.ok(rate('Remote – California only')<100)
  assert.ok(rate('US, not remote')<100)
  assert.ok(rate('Remote, Canada')<100)
  assert.equal(linkFit({location:'Remote, Canada'},{locations:'Remote'}).ratings.location,100)
  assert.equal(linkFit({description:'Location: Salem, OR'},{locations:'Salem'}).ratings.location,100)
})

test('years compare only clear experience benchmarks and use the low end of ranges',()=>{
  assert.equal(linkFit(job,{years:'4'}).ratings.experience,100)
  assert.equal(linkFit(job,{years:3}).ratings.experience,20)
  const rate=description=>linkFit({description},{years:3}).ratings.experience
  assert.equal(rate('10+ years of experience required.'),20)
  assert.equal(rate('3 years’ experience in research.'),100)
  assert.equal(rate('We have 25 years of experience.'),50)
  assert.equal(rate('8 years of experience preferred.'),50)
  assert.equal(rate('5 years of experience. 2 years of industry experience.'),50)
  assert.equal(rate('Over 20 years in business.'),50)
})

test('annual minimum compares explicit USD salaries, never hourly, bonus or foreign amounts',()=>{
  const rate=pay=>linkFit({pay},{minSalary:'115000'}).ratings.compensation
  assert.equal(linkFit(job,{minSalary:115000}).ratings.compensation,65)
  assert.equal(rate('$115K - $150K per year'),100)
  assert.equal(rate('USD 90,000 / year'),20)
  assert.equal(rate('$123,456/year'),100)
  assert.equal(rate('$70/hour'),50)
  assert.equal(rate('$150,000 annual bonus'),50)
  assert.equal(rate('CAD $145,000/year'),50)
  assert.equal(rate('$150,000–$100,000/year'),50)
  assert.equal(rate('$13,0,000/year'),50)
})
