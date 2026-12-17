import test from 'node:test'
import assert from 'node:assert/strict'
import {documents,stageChanges} from './application-chat.mjs'
import {passages,revise} from './review-ai.mjs'
import {sectionIssue} from './resume-sections.mjs'

for(const [source,faithful,changed] of [
  ['Inspected up to 29 parcels per day.', 'Each day I inspected a maximum of 29 parcels.', 'Inspected at least 29 parcels per day.'],
  ['Filed at least 17 reports per month.', 'Every month, I filed a minimum of 17 reports.', 'Filed fewer than 17 reports per month.']
]){
  test('both editors preserve recurring work when the time period moves first — '+source,()=>{
    const job={resume:'SAMPLE PERSON\r\nEXPERIENCE\r\nExample Works\r\n2018 – 2020\r\n• '+source,coverLetter:''}
    const rows=documents(job),row=rows.find(r=>r.text==='• '+source)
    const part=passages('resume',job.resume).find(r=>r.text===row.text)
    const line=after=>revise(job.resume,part,'• '+after,null,job)
    const chat=after=>stageChanges(job,rows,[{id:row.id,after:'• '+after}]).resume
    for(const apply of [line,chat]){
      assert.equal(apply(faithful),job.resume.replace(source,faithful))
      assert.throws(()=>apply(changed),/Check evidence/)
      for(const text of [faithful.replace(/\d+/,'99'),faithful.replace(' I ',' we '),
        faithful.replace(/day|month/,'year'),faithful+' I led my team.',faithful.replace(' I ',' I personally ')])
        assert.throws(()=>apply(text))
    }
    assert.match(sectionIssue({...part,section:'summary'},'• '+faithful),/first-person/)
    assert.match(sectionIssue(part,'• I '+source.toLowerCase()),/first-person/)
    assert.equal(sectionIssue(part,'• '+source),'')
  })
}
