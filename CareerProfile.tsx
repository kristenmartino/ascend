import LetterLibrary from './quality/LetterLibrary'
import {createContext,useContext,useEffect,useRef,useState} from 'react'
import {FoundationImport} from './FoundationControls'
import {readProfileFile} from './career-profile.mjs'
import s from './Workspace.module.css'

export const ProfileContext=createContext<any>(null)

export function useCareerProfile(access){
  const [saved,show]=useState<any>(null)
  const [loading,load]=useState(true)
  const [saving,write]=useState(false)
  const [error,warn]=useState('')
  const [open,manage]=useState(false)
  const request=useRef(0)
  async function refresh(){
    const id=++request.current
    load(true);warn('')
    try{
      const next=await access()
      if(id===request.current)show(next)
    }catch{
      if(id===request.current)warn('Could not load your career profile. Check your connection and try again.')
    }finally{if(id===request.current)load(false)}
  }
  // Workspace remounts on account changes and explicit workspace refresh.
  useEffect(()=>{void refresh();return ()=>{request.current++}},[])
  async function save(profile,keepOpen=false){
    if(!saved||loading||saving)return
    const id=++request.current
    write(true);warn('')
    try{
      const next=await access({profile,revision:saved.revision})
      if(id===request.current){show(next);if(!keepOpen)manage(false);return true}
    }catch{
      if(id===request.current)warn('Could not confirm this change. Reload your saved profile before trying again.')
    }finally{if(id===request.current)write(false)}
  }
  return {profile:saved?.profile,ready:!!saved,loading,saving,error,refresh,save,open,manage}
}

export function ProfileLink({disabled=false,label=''}){
  const state=useContext(ProfileContext)
  if(!state)return null
  if(state.loading)return <span role="status">Loading career profile…</span>
  return <button type="button" className={s.link} disabled={disabled||state.saving} onClick={()=>state.manage(true)}>
    {label||(!state.ready?'Retry career profile':state.profile?'Manage profile':'Add career profile')}
  </button>
}

export function ProfileDialog({Dialog,preview,actor}){
  const {profile,ready,loading,saving,error,refresh,save,manage}=useContext(ProfileContext)
  const [candidate,select]=useState<any>()
  const [issue,report]=useState('')
  const [reading,read]=useState(false)
  const busy=saving||reading||loading
  async function choose(file){
    if(!file)return
    read(true);report('');select(undefined)
    try{select(await readProfileFile(file))}
    catch(e){report(e.message)}
    finally{read(false)}
  }
  return <Dialog title="Career profile" subtitle={preview?'Local preview':'Private account'} busy={busy}
    close={()=>manage(false)} dismiss="Close" error={issue||error}
    footer={candidate!==undefined&&!error&&<button className={s.primary} disabled={busy} onClick={()=>save(candidate)}>
      {saving?'Saving…':candidate===null?'Confirm removal':profile?'Replace saved profile':'Save profile'}
    </button>}>
    <p>{preview?'This fictional profile stays in this browser.':'Only '+actor+' can access this profile in Ascend. It loads automatically when you sign in on any device.'}</p>
    <p>Ascend uses it for drafting and review. Your workspace can see saved drafts and scoring criteria. Hosted drafting may use selected examples.</p>
    {profile&&<p><b>{profile.name}</b> · {profile.items.length} examples · Version {profile.version}</p>}
    {profile&&ready&&!error&&candidate===undefined&&<details className={s.trace}>
      <summary>Foundational résumés ({profile.library?.stars?.length||0})</summary>
      <FoundationImport profile={profile} disabled={busy} onSave={p=>save(p,true)}/>
      {profile.library?.stars?.map((x,i)=><p key={i}>{x.label} · v{x.revision||1} · {x.ids.length} example matches</p>)}
    </details>}
    {profile&&ready&&!error&&candidate===undefined&&<LetterLibrary profile={profile} job={{}} family="" disabled={busy} save={p=>save(p,true)}/>}
    {loading?<p role="status">Loading career profile…</p>:error?
      <button className={s.btn} onClick={()=>{select(undefined);refresh()}}>Reload saved profile</button>:
      ready&&<>
        <label>{profile?'Choose a replacement':'Choose Ascend-Profile.json'} · Up to 1 MB
          <input type="file" accept=".json" disabled={busy} onChange={e=>{void choose(e.target.files?.[0]);e.target.value=''}}/>
        </label>
        {candidate&&<p role="status">Selected {candidate.name} · {candidate.items.length} examples · Version {candidate.version}</p>}
        {profile&&(candidate===null?<p role="alert">Remove your profile from this account? Existing drafts and saved answers will remain.</p>:
          <button className={s.link} disabled={busy} onClick={()=>{report('');select(null)}}>Remove saved profile</button>)}
      </>}
  </Dialog>
}
