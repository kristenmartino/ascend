import {useEffect,useRef,useState} from 'react'
import {blankDefaults,currentChoices} from './private-us-defaults.mjs'
import m from './SignedMaterials.module.css'

const fields=[
  ['workUS','Authorized to work in the United States'],
  ['sponsorUS','Need U.S. employment visa sponsorship now or in the future']
]
const empty=()=>({revision:0,values:blankDefaults()})

export default function PrivateUsDefaults({access,packet,answers,disabled}){
  const [saved,setSaved]=useState(empty)
  const [edit,setEdit]=useState(blankDefaults)
  const [mode,setMode]=useState('loading')
  const [message,announce]=useState('')
  const sequence=useRef(0)
  const choices=currentChoices(packet,answers)
  const both=!!choices.workUS&&!!choices.sponsorUS
  const active=!!saved.values.workUS||!!saved.values.sponsorUS
  const same=(v)=>v.workUS===saved.values.workUS&&v.sponsorUS===saved.values.sponsorUS
  const blocked=disabled||mode!=='ready'

  async function sync(values?:ReturnType<typeof blankDefaults>){
    if(values&&(blocked||same(values)))return
    const id=++sequence.current
    setMode(values?'saving':'loading')
    announce('')
    try{
      const result=values?await access('saveDefaults',{
        values,revision:saved.revision,consent:!!(values.workUS||values.sponsorUS)
      }):await access('readDefaults')
      if(id!==sequence.current)return
      setSaved(result.saved);setEdit(result.saved.values);setMode('ready')
      if(values)announce(values.workUS||values.sponsorUS?
        'Private defaults saved. This review is unchanged.':'Defaults cleared. Existing reviews are unchanged.')
    }catch{
      if(id!==sequence.current)return
      setMode('error')
    }
  }
  useEffect(()=>{
    void sync()
    return ()=>{sequence.current++}
  },[])
  return <section className={m.card} aria-label="Private eligibility defaults">
    <h3>U.S. eligibility defaults</h3>
    <p>Only you can use these answers in this browser profile. New reviews start with your choices for matching questions. You can change them for each job.</p>
    <p>Saving a default leaves existing drafts and approvals unchanged. You still review every application.</p>
    {mode==='error'?<>
      <p role="alert">Could not verify your defaults. Reload them before making another change.</p>
      <button type="button" className={m.secondary} disabled={disabled} onClick={()=>void sync()}>Reload defaults</button>
    </>:mode==='loading'?<p role="status">Checking private defaults…</p>:<>
      <div className={m.preferenceGrid}>
        {fields.map(([key,label])=><label key={key}>{label}
          <select disabled={blocked} value={edit[key]} onChange={e=>{announce('');setEdit({...edit,[key]:e.target.value})}}>
            <option value="">Ask each time</option>
            <option value="Yes">Yes</option><option value="No">No</option>
          </select>
        </label>)}
      </div>
      {both&&!same(choices)&&same(edit)&&<div className={m.copy}>
        <p>Current review · Work authorization <strong>{choices.workUS}</strong> · Sponsorship <strong>{choices.sponsorUS}</strong></p>
        <button type="button" disabled={blocked} onClick={()=>void sync(choices)}>Save these two answers as my defaults</button>
      </div>}
      <div className={m.preferenceActions}>
        {!same(edit)&&<button type="button" disabled={blocked} className={m.secondary} onClick={()=>void sync(edit)}>Save default changes</button>}
        {!same(edit)&&<button type="button" disabled={blocked} className={m.secondary} onClick={()=>setEdit(saved.values)}>Cancel changes</button>}
        {active&&<button type="button" disabled={blocked} className={m.secondary} onClick={()=>void sync(blankDefaults())}>Clear defaults</button>}
      </div>
      <small role="status">{mode==='saving'?'Verifying your changes…':message||(!same(edit)?'Default changes are unsaved.':active?'Saved privately for future reviews.':'No automatic answers saved.')}</small>
    </>}
  </section>
}
