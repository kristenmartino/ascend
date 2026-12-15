import {useState} from 'react'
import s from './Workspace.module.css'

export default function SignIn({login,busy,error,configured}:any){
  const [email,setEmail]=useState('')
  const [password,setPassword]=useState('')
  return <main className={s.signin}>
    <form onSubmit={e=>{e.preventDefault(); if(configured&&!busy)login(email.trim(),password)}}>
      <div className={s.brand}>
        <svg viewBox="0 0 36 36" height="38" width="38" aria-hidden="true">
          <rect width="36" height="36" rx="10" fill="#104c40"/>
          <path d="M5 26 15 8h4L9 26zM12 26 22 8l10 18h-4l-6-11-6 11z" fill="#e1fae9"/>
          <path d="m19 26 3-5 3 5z" fill="#efc578"/>
        </svg>Ascend
      </div>
      <h1>Welcome back</h1>
      {configured?<><p>Sign in to your private job search workspace.</p>
        <label>Email<input name="email" autoComplete="username" type="email" value={email} required onChange={e=>setEmail(e.target.value)}/></label>
        <label>Password<input name="password" autoComplete="current-password" type="password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>
        <button className={s.primary} disabled={busy} type="submit">{busy?'Signing in…':'Sign in'}</button></>
        :<p>Private workspace sign-in is unavailable. Check the workspace configuration.</p>}
      {error&&<div className={s.error} role="alert">{error}</div>}
    <a className={s.sampleLink} target="_blank" rel="noopener noreferrer" href="/sample">Try tailoring with a sample role</a></form>
  </main>
}
