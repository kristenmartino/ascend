import {useEffect,useState} from 'react'
import {openMaterials,pin} from './signed-materials.mjs'
import {takeInvitation,acceptInvitation} from './helper-access.mjs'
import s from './Workspace.module.css'

export default function SignIn({login,busy,error,configured}:any){
  const [email,setEmail]=useState('')
  const [password,setPassword]=useState('')
  const [invite,useInvite]=useState<{hash?:string,token?:string}|null>(null)
  const [message,notice]=useState('')
  const [stage,setStage]=useState(false)
  const [pending,setPending]=useState<File|null>(null)
  const [checking,check]=useState(false)
  const [invalid,reject]=useState(false)
  useEffect(()=>{
    const token=takeInvitation(window)
    if(token)useInvite(token)
    setStage(location.hash==='#review'&&window.self===window.top)},[])
  async function prepare(file:File){
    check(true);reject(false);setPending(null)
    try{
      if((await openMaterials(file)).source!==pin)throw Error('Update the existing review after signing in.')
      setPending(file)
    }catch{reject(true)}
    finally{check(false)}
  }
  async function join(){
    if(!invite||checking)return
    check(true)
    try{
      await acceptInvitation({base:process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,''),key:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY},invite,email,password)
      setPassword('');useInvite(null)
      notice('Invitation accepted. Sign in with your new password.')
    }catch{notice('Could not complete setup. Verify the invited email and link before trying again.')}
    finally{check(false)}
  }
  return <main className={s.signin}>
    <form onSubmit={e=>{e.preventDefault(); if(configured&&!busy&&!checking)invite?void join():login(email.trim(),password,pending)}}>
      <div className={s.brand}>
        <svg viewBox="0 0 36 36" height="38" width="38" aria-hidden="true">
          <rect width="36" height="36" rx="10" fill="#104c40"/>
          <path d="M5 26 15 8h4L9 26zM12 26 22 8l10 18h-4l-6-11-6 11z" fill="#e1fae9"/>
          <path d="m19 26 3-5 3 5z" fill="#efc578"/>
        </svg>Ascend
      </div>
      <h1>{invite?'Join the shared workspace':'Welcome back'}</h1>
      {message&&<p role="status">{message}</p>}
      {configured?<><p>{invite?'Enter the invited email and choose a password of at least 12 characters. You can help review shared applications. Files and preferences saved privately stay separate.':'Sign in to your job search workspace.'}</p>
        <label>Email<input name="email" autoComplete="username" type="email" value={email} required onChange={e=>setEmail(e.target.value)}/></label>
        <label>Password<input name="password" autoComplete={invite?'new-password':'current-password'} minLength={invite?12:undefined} type="password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>
        {stage&&<section aria-label="Private review import" style={{marginBottom:16,background:'#edf4ef',padding:14,borderRadius:10}}>
          {pending?<><b>Private review ready for sign-in</b>
            <p style={{margin:'6px 0'}}>Signing in to the matching account saves the encrypted materials privately. Use this Chrome profile to reopen them. Sending stays paused.</p>
            <button type="button" className={s.link} disabled={busy} onClick={()=>setPending(null)}>Remove from sign-in</button></>:
            <details><summary style={{cursor:'pointer'}}>Prepare a new private review</summary>
              <p style={{margin:'8px 0'}}>Only for a first import. Your review is encrypted in this browser and saved after sign-in. Existing reviews open automatically.</p>
              <label>Choose review packet<input type="file" accept=".json,application/json" disabled={checking||busy} onChange={e=>{
                const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)void prepare(f)
              }}/></label>
              {checking&&<span role="status">Checking materials…</span>}
              {invalid&&<span role="alert">The file does not match the prepared review.</span>}
            </details>}
        </section>}
        <button className={s.primary} disabled={busy||checking} type="submit">{busy?'Signing in…':invite?'Accept invitation':'Sign in'}</button></>
        :<p>Private workspace sign-in is unavailable. Check the workspace configuration.</p>}
      {error&&<div className={s.error} role="alert">{error}</div>}
    <a className={s.sampleLink} target="_blank" rel="noopener noreferrer" href="/sample">Try tailoring with a sample role</a></form>
  </main>
}
