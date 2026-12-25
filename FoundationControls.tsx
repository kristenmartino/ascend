import {useState,useContext,useRef,useEffect} from 'react'
import {ProfileContext} from './CareerProfile'
import {foundation,addFoundations,displayRef} from './foundations.mjs'
import s from './Workspace.module.css'

export function FoundationImport({profile,version,disabled,onSave}:any){
  const account=useContext(ProfileContext)
  const [reading,read]=useState(false)
  const [notice,tell]=useState('')
  const [issues,warn]=useState<string[]>([])
  const current=useRef(profile)
  useEffect(()=>{current.current=profile;return ()=>{current.current=null}},[profile])
  if(!profile||!account)return null
  const busy=disabled||reading||account.saving||account.loading
  async function ingest(files:File[]){
    if(busy||!files.length&&!version)return
    tell('');warn([])
    if(files.length>30)return warn(['Choose up to 30 files at a time.'])
    const refs=[],errors=[]
    read(true)
    try{
      if(version)refs.push(await foundation(profile,version.resume,version.title,version.tailoring?.familyId))
      else{
        const {resumeText}=await import('./foundation-files.mjs')
        for(const file of files){
          if(current.current!==profile)return
          try{
            if(file.name.startsWith('~$'))throw Error()
            refs.push(await foundation(profile,await resumeText(file),file.name))
          }catch{errors.push(file.name+' · Check the name, role, text and profile match.')}
        }
      }
      if(current.current!==profile)return
      warn(errors)
      if(!refs.length)return
      const next=addFoundations(profile,refs)
      if(next===profile)return tell('Already in your foundations.')
      const n=next.library.stars.filter(x=>x.key&&!profile.library?.stars.some(r=>r.key===x.key)).length
      const saved=await (onSave?onSave(next):account.save(next))
      if(saved)tell('Saved '+n+' matching foundation'+(n===1?'':'s')+'. Duplicate copies count once.')
    }catch{warn(['Could not add this selection. Check the name, role, profile match and 100-foundation limit.'])}
    finally{read(false)}
  }
  return <div>
    {version?<button type="button" className={s.link} disabled={busy} onClick={()=>ingest([])}>Mark as foundational</button>:
      <label>Add foundational résumés · DOCX or text PDF, up to 5 MB each
        <input type="file" multiple accept=".docx,.pdf" disabled={busy} onChange={e=>{
          const files=Array.from(e.target.files||[]);e.target.value='';void ingest(files)
        }}/>
      </label>}
    {!version&&<small>Ascend categorizes files on this device and saves matches in your private profile. Original files and unmatched wording stay out of your profile.</small>}
    {(notice||reading)&&<p role="status">{reading?'Matching approved examples…':notice}</p>}
    {issues.length>0&&<div role="alert">{issues.map((x,i)=><p key={i}>{x}</p>)}</div>}
    {version&&account.error&&<p role="alert">{account.error}</p>}
  </div>
}

export function FoundationReview({profile,plan,result,choice,onChange,disabled}:any){
  const refs=plan.references
  const star=refs.star
  const stars=profile.library?.stars||[]
  if(!stars.length)return null
  const selected=result.trace.sources.map(x=>x.id)
  const matches=star?.ids||[]
  const groups=[
    ['Matched in the foundation',selected.filter(id=>matches.includes(id))],
    ['Added from your profile',selected.filter(id=>!matches.includes(id))],
    ['Left out of this draft',matches.filter(id=>!selected.includes(id))]
  ] as const
  return <details className={s.trace}>
    <summary>How Ascend built this résumé</summary>
    <p>{star?(refs.mode==='start'?'Started from ':'Used as a reference · ')+displayRef(star):
      choice.mode==='none'?'Profile only.':'No matching foundation for this role.'} · {plan.family.name}</p>
    {refs.support.length>0&&<p>Additional references · {refs.support.map(displayRef).join(', ')}</p>}
    {star&&<p>{choice.index!=null?'Selected for this draft.':refs.mode==='start'?'The role and skills match. Ascend kept the order of matching bullets within each employer and the placement of skills.':'Ascend used examples and skills from this résumé to rank evidence for the posting.'}</p>}
    <small>Matches can be approximate. Only approved profile wording is used for experience bullets.</small>
    {groups.map(([label,ids])=>ids.length>0&&<details key={label}><summary>{label} ({ids.length})</summary>
      {ids.map(id=><p key={id}>{profile.items.find(i=>i.id===id)?.text}
        {matches.includes(id)&&<small> · {star.exact?.includes(id)?'Wording matched at import':'Related example'}</small>}</p>)}
    </details>)}
    <div className={s.pair}>
      <label>Foundation for this job<select className="foundation-select" disabled={disabled} value={choice.index??''} onChange={e=>
        onChange({...choice,index:e.target.value===''?undefined:Number(e.target.value),mode:choice.mode==='none'?'auto':choice.mode})}>
        <option value="">Automatic</option>
        {stars.map((x,i)=><option key={i} value={i}>{displayRef(x)}</option>)}
      </select></label>
      <label>Drafting approach<select className="foundation-approach" disabled={disabled} value={choice.mode||'auto'} onChange={e=>onChange({...choice,mode:e.target.value})}>
        <option value="auto">Automatic</option><option value="reference" disabled={!star&&choice.index==null&&choice.mode!=='none'}>Use as reference</option>
        <option value="start" disabled={!star&&choice.index==null&&choice.mode!=='none'}>Start from this</option><option value="none">Profile only</option>
      </select></label>
    </div>
    <small>Changing either option rebuilds this preview locally. Your saved materials stay unchanged.</small>
  </details>
}
