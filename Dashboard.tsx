import {useEffect,useState} from 'react'
import {rank} from './ranking.mjs'
import Head from 'next/head'
const base=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
const stages=['Saved','Preparing','Applied','Interview','Offer','Closed']
const weights={skills:40,experience:25,interest:15,location:10,compensation:10}
const blank=()=>({id:'',company:'',title:'',status:'Saved',notes:'',ratings:Object.fromEntries(Object.keys(weights).map(k=>[k,50]))})
type Job=ReturnType<typeof blank>
const initial={jobs:[] as Job[],weights}
const storage='ascend.preview.v1'
export default function Home(){
 const [data,set]=useState(initial),[token,login]=useState(''),[rev,version]=useState(0)
 const [draft,edit]=useState<Job|null>(null),[settings,tune]=useState<typeof weights|null>(null)
 const [error,warn]=useState(''),[busy,wait]=useState(false),[filter,select]=useState('All'),[q,search]=useState('')
 useEffect(()=>{if(process.env.NODE_ENV==='development'&&!base&&!key&&['localhost','127.0.0.1'].includes(location.hostname)){
 try{set(JSON.parse(localStorage.getItem(storage)||'null')||initial);login('preview')}catch{warn('Cannot open local data.')}
 }},[])
 async function run(fn:()=>Promise<void>){wait(true);warn('');try{await fn()}catch(e){warn(e instanceof Error?e.message:'Request failed')}finally{wait(false)}}
 async function sync(t:string,next?:typeof data){
 const r=await fetch(base+'/rest/v1/pipeline?id=eq.1'+(next?'&revision=eq.'+rev:''),{method:next?'PATCH':'GET',headers:{apikey:key!,Authorization:'Bearer '+t,'Content-Type':'application/json',Prefer:'return=representation'},body:next?JSON.stringify({revision:rev+1,data:next}):undefined})
 if(!r.ok)throw Error('Access failed. Sign in again to refresh your session.')
 const [row]=await r.json()
 if(!row)throw Error(next?'Workspace changed. Copy your edits and reload before retrying.':'Workspace access required.')
 set(row.data||initial);version(row.revision);login(t)
 }
 function save(next:typeof data){run(async()=>{if(token==='preview'){localStorage.setItem(storage,JSON.stringify(next));set(next)}else await sync(token,next);edit(null);tune(null)})}
 const rows=data.jobs.map(j=>({...j,...rank(j.ratings,data.weights)})).sort((a,b)=>b.score-a.score)
 const visible=rows.filter(j=>(filter==='All'||j.status===filter)&&(j.company+' '+j.title).toLowerCase().includes(q.toLowerCase()))
 return <main><Head><title>Ascend · Opportunities</title></Head>
 <header><strong>◢ Ascend</strong>{token==='preview'?'Local preview · This browser only':token?<button onClick={()=>location.reload()}>Lock workspace</button>:'Private workspace'}</header>
 {!token?<section><h1>Welcome to Ascend</h1>{base&&key?<form onSubmit={e=>{e.preventDefault();const body=JSON.stringify(Object.fromEntries(new FormData(e.currentTarget)));run(async()=>{
 const r=await fetch(base+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body})
 if(!r.ok)throw Error('Sign-in failed. Check your email and password.')
 await sync((await r.json()).access_token)
 })}}><label>Email<input required type="email" name="email"/></label><label>Password<input required type="password" name="password"/></label><button disabled={busy}>Sign in</button></form>:<p>Shared sign-in is awaiting configuration.</p>}</section>:<>
 <header><h1>Opportunities</h1><div><button onClick={()=>tune(data.weights)}>Fit weights</button> <button className="primary" onClick={()=>edit(blank())}>＋ Add role</button></div></header>
 <nav>{['All',...stages].map(s=><button key={s} aria-pressed={filter===s} onClick={()=>select(s)}>{s}<b>{rows.filter(j=>s==='All'||j.status===s).length}</b></button>)}</nav>
 <section><input type="search" placeholder="Search company or role" aria-label="Search company or role" value={q} onChange={e=>search(e.target.value)}/>
 {!visible.length&&<p>{rows.length?'No matching roles.':'Add your first role to compare opportunities by fit.'}</p>}
 {visible.map(j=><article key={j.id}><button className="row" onClick={()=>edit(data.jobs.find(x=>x.id===j.id)!)}><span><strong>{j.title}</strong><br/>{j.company}</span><span>{j.status}</span><strong>{j.score.toFixed(1)} fit</strong></button><details><summary>Score breakdown</summary>{Object.entries(j.contributions).map(([k,v])=>k+' '+Number(v).toFixed(1)).join(' · ')}</details></article>)}</section>
 {(draft||settings)&&<aside><form onSubmit={e=>{e.preventDefault();if(settings)return save({...data,weights:settings})
 if(!draft)return
 const job={...draft,id:draft.id||crypto.randomUUID(),title:draft.title.trim(),company:draft.company.trim()}
 if(!job.title||!job.company)return warn('Enter a company and role.')
 if(!draft.id&&data.jobs.some(j=>j.title.toLowerCase()===job.title.toLowerCase()&&j.company.toLowerCase()===job.company.toLowerCase())&&!confirm('A similar role exists. Save another opening?'))return
 save({...data,jobs:[job,...data.jobs.filter(j=>j.id!==job.id)]})
 }}><h2>{settings?'Fit weights':draft?.id?'Edit role':'Add role'}</h2>
 {draft&&<>{(['company','title','notes'] as const).map(k=><label key={k}>{k}<input required={k!=='notes'} value={draft[k]} onChange={e=>edit({...draft,[k]:e.target.value})}/></label>)}<label>Stage<select value={draft.status} onChange={e=>edit({...draft,status:e.target.value})}>{stages.map(s=><option key={s}>{s}</option>)}</select></label></>}
 <p>{settings?'Weights are normalized to 100%. Changes apply to everyone.':'Rate each area from 0 to 100. Start at 50 for unknowns.'}</p>
 {Object.entries(settings||draft!.ratings).map(([k,v])=><label key={k}>{k} · {v}<input type="range" min="0" max="100" value={v} onChange={e=>{const n=+e.target.value;if(settings)tune({...settings,[k]:n});else if(draft)edit({...draft,ratings:{...draft.ratings,[k]:n}})}}/></label>)}
 <button type="button" disabled={busy} onClick={()=>{edit(null);tune(null);warn('')}}>Cancel</button> <button className="primary" disabled={busy||!!settings&&!Object.values(settings).some(Boolean)}>Save</button></form></aside>}</>}
 {error&&<p role="alert">{error}</p>}
 <style jsx global>{`
 *{box-sizing:border-box}body{margin:0;background:#f4f6f5;color:#173432;font:15px system-ui}main{max-width:1100px;margin:auto;padding:3vw}header,nav,.row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}header:first-child{border-bottom:1px solid #ccd8d4;padding-bottom:20px}header strong{font-size:23px}h1{font-size:clamp(26px,4vw,42px);letter-spacing:-.045em}nav{margin:18px 0}button,input,select{font:inherit;color:inherit;background:white;border:1px solid #dbe4e1;border-radius:9px;padding:10px 14px}button{cursor:pointer}button:hover{background:#e4f4ee}nav button{flex:1;text-align:left}b{display:block;font-size:26px;margin-top:8px}.primary,[aria-pressed=true]{background:#12594f!important;color:white}section,form{background:white;border-radius:16px;padding:22px}article{border-top:1px solid #e1eae7;padding:12px 0}.row{width:100%;border:0;text-align:left}.row span:first-child{flex:1;min-width:135px;overflow-wrap:anywhere}details,p{color:#546e69}details{padding-left:14px;font-size:13px;cursor:pointer}aside{position:fixed;inset:0;background:#102e3266;display:grid;justify-items:end}form{width:min(460px,100%);overflow:auto}input,select{width:100%;display:block;margin:5px 0 14px;accent-color:#147568}label{text-transform:capitalize}button:disabled{opacity:.5}[role=alert]{position:fixed;bottom:0;background:#842e23;color:white;padding:16px}
 `}</style></main>
}
