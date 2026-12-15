import Head from 'next/head'
import {useState} from 'react'
import Tailor from '../TailorPanel'
import {sampleProfile,sampleJobs} from '../sample-data.mjs'
import s from '../Workspace.module.css'
export default function Sample(){
 const [index,select]=useState(0)
 const job=sampleJobs[index]
 return <main className={s.app}>
   <Head><title>Ascend · Tailoring sample</title><meta name="robots" content="noindex,nofollow"/></Head>
   <div className={s.sampler}>
     <div className={s.inline}><a href="/" className={s.link}>← Ascend</a><small>Fictional data · No changes saved</small></div>
     <h1>Try application tailoring</h1>
     <div className={s.scroll}>
       <label>Sample role<select value={index} onChange={e=>select(Number(e.target.value))}>{sampleJobs.map((j,i)=><option value={i} key={j.title}>{j.title} · {j.company}</option>)}</select></label>
       <p>{job.description}</p>
       <Tailor key={index} job={job} sample profile={sampleProfile} setProfile={()=>{}} useDraft={()=>{}}/>
     </div>
   </div>
 </main>
}
