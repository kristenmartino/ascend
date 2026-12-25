import {FoundationImport} from './FoundationControls'
import {displayRef,foundation,addFoundations} from './foundations.mjs'
import {useState} from 'react'
import {claimIssue} from './claim-review.mjs'
import {importProjects,inventory,validateLibrary,wordingOptions} from './career-context.mjs'
import {styleOptions} from './quality/library.mjs'
import s from './Workspace.module.css'

export default function CareerLibrary({profile,job,plan,setProfile,disabled}:any){
  const [error,warn]=useState('')
  const lib=profile.library||{owner:profile.name,stars:[],projects:[],styles:[]}
  const refs=plan?.references
  const rows=inventory(profile,job)
  const change=patch=>{
    try{
      const next={...profile,library:{...lib,...patch}}
      validateLibrary(next)
      setProfile(next);warn('')
    }catch(e){warn(e.message)}
  }
  async function star(){
    try{
      const ref=await foundation(profile,job.resume,job.title,plan.family.id)
      const next=addFoundations(profile,[ref])
      if(next===profile)return warn('Already in your foundations.')
      warn('');await setProfile(next)
    }catch{warn('Check the applicant name, role and matching profile examples or skills.')}
  }
  const options=wordingOptions(profile,job)
  function remember(item,text){
    const id=crypto.randomUUID()
    const items=profile.items.map(x=>x.id===item.id?{...x,text,variant:id,original:x.original||{text:x.text,variant:x.variant}}:x)
    setProfile({...profile,version:id,items})
    warn('')
  }
  function download(){
    const {references,...saved}=profile
    const url=URL.createObjectURL(new Blob([JSON.stringify(saved,null,2)],{type:'application/json'}))
    const a=document.createElement('a')
    a.href=url;a.download='Ascend-Profile-Hybrid.json';a.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <details className={s.trace}>
    <summary>Career library · {lib.projects.length} catalog records · {Object.keys(lib.storyTopics||{}).length} story matches · {lib.stars.length} starred foundations</summary>
    <p>{refs?.star?'Starting reference · '+refs.star.label:'No starred reference matched this role.'} {refs?.prior.length||0} related approved versions. References guide example and skill order. Only profile wording can enter a new draft.</p>
    {refs?.prior.map(x=><small key={x.job+'-'+x.number}>{x.label} · v{x.number} · {x.ids.length} matched examples<br/></small>)}
    <p>Changes save to your private career profile. Download a copy for your records.</p>
    <FoundationImport profile={profile} disabled={disabled} onSave={setProfile}/>
    <div className={s.generate}>
      {job.resume&&plan&&<button type="button" className={s.btn} disabled={disabled} onClick={star}>Star this résumé as foundational</button>}
      <button type="button" className={s.btn} disabled={disabled} onClick={download}>Download private profile</button>
    </div>
    {lib.stars.map((x,i)=><div key={i}>{displayRef(x)} · {profile.roles.find(r=>r.id===x.family)?.name} · {x.ids.length} examples
      <button className={s.link} type="button" disabled={disabled} onClick={()=>change({stars:lib.stars.filter((_,j)=>j!==i)})}>Remove foundation</button></div>)}
    {options.length>0&&<details><summary>Review edited wording for future drafts ({options.length})</summary>
      <p>Confirm only wording that describes the same work. This updates the example in your saved profile.</p>
      {options.map(({row,item,text})=>{
        const issue=claimIssue({...row,text:'• '+item.text},'• '+text,job,profile)
        return <div key={row.start}>
          <p>Source · {item.text}</p><p>Edited · {text}</p><small>{item.limits.join(' · ')}</small>
          {issue?<p>{issue}</p>:<button type="button" className={s.btn} disabled={disabled} onClick={()=>remember(item,text)}>Confirm wording for future drafts</button>}
        </div>
      })}
    </details>}
    <details><summary>Writing preferences</summary>
      {styleOptions.map(o=><label key={o.code} className={s.pick}>
        <input type="checkbox" disabled={disabled} checked={lib.styles.includes(o.code)} onChange={e=>change({styles:e.target.checked?[...lib.styles,o.code]:lib.styles.filter(x=>x!==o.code)})}/>{o.label}
      </label>)}
    </details>
    <details><summary>Explore projects · {rows.filter(x=>x.kind==='review').length} need approved wording</summary>
      <label>Load or replace projects.json<input type="file" disabled={disabled} accept=".json" onChange={async e=>{
        const file=e.target.files?.[0];e.target.value=''
        if(!file)return
        try{
          if(file.size>500000)throw Error('Choose a smaller project catalog.')
          setProfile(importProjects(profile,JSON.parse(await file.text())));warn('')
        }catch{warn('Choose a valid projects.json matching the connected profile.')}
      }}/></label>
      {rows.map(x=><details key={x.kind+x.id}><summary>{x.label} · {x.kind==='review'?'Needs review':x.kind}{x.included?' · In résumé':''}</summary>
        <p>{x.text}</p><small>{x.limits.join(' · ')}</small>
        {x.matches.length>0&&<p>Posting overlap · {x.matches.slice(0,8).join(', ')}</p>}
      </details>)}
    </details>
    {error&&<p role="alert">{error}</p>}
  </details>
}
