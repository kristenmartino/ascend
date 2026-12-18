import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {sha256} from '../complete/pinned.mjs'

const families={P:'Payments analytics',E:'Analytics engineering',B:'BI development',R:'Reporting',D:'Data analysis'}
const channels={T:'Employer ATS',S:'Employer site',G:'Aggregator'}
const paths={N:'Named team',A:'Agency only',C:'Careers page',P:'Public referral program',T:'Named recruiter'}
const preferred={D:'Dashboard ownership',U:'User testing',X:'Dashboard ownership and user testing'}
const file=name=>readFileSync(new URL(name,import.meta.url),'utf8')
export function inputs() {
  const raw=file('slates.txt')
  const study='ascend-69-blind-'+sha256(raw+file('protocol.md')).slice(0,16)
  const slates=raw.trim().split('\n').map((line,index)=>{
    const num=String(index+1).padStart(2,'0')
    const id='F'+num
    assert.ok(line.startsWith(num+': '))
    const jobs=line.slice(4).split(', ').map((code,i)=>{
      assert.match(code,/^(?:[PE]\+?|[BRD]) \d+ \d+ [RH] \d+[TSG] [DUX] [NACPT]$/)
      const [role,pay,days,loc,ad,pref,path]=code.split(' ')
      const age=Number(ad.slice(0,-1))
      assert.ok(pay>=76 && pay<=145 && days>=7 && days<=75 && age>=1 && age<=45)
      return {id:id+'-'+(i+1),title:families[role[0]]+(role.endsWith('+')?' · Lead pathway':''),
        pay:'$'+pay+',000',firstPay:days+' days',location:loc==='R'?'US remote':'Hybrid · 2 days local',
        posting:age+(age===1?' day':' days')+' ago · '+channels[ad.at(-1)],preferred:preferred[pref],
        path:paths[path],code}
    })
    assert.equal(new Set(jobs.map(j=>j.code)).size,5)
    assert.equal(jobs.length,5)
    return {id,jobs}
  })
  assert.equal(slates.length,12)
  return {study,slates}
}

export function packet() {
  const {study,slates}=inputs()
  return {study,slates:slates.map(({id,jobs})=>({id,jobs:jobs.map(({code,...display})=>display)}))}
}
