import {useState} from 'react'
import {localHandoff} from './local-handoff.mjs'
import s from './Workspace.module.css'

export default function LocalHandoff({job,busy,dirty}:any){
  const [message,setMessage]=useState<{prompt:string,text:string}|null>(null)
  const task=localHandoff(job)
  if(!task||dirty)return null

  async function copy(){
    if(busy||dirty||localHandoff(job)?.prompt!==task.prompt)return
    try{
      await navigator.clipboard.writeText(task.prompt)
      setMessage({prompt:task.prompt,text:'Copied. Paste into your browser assistant with the posting open.'})
    }catch{
      setMessage({prompt:task.prompt,text:'Clipboard unavailable. Select the instructions below to copy manually.'})
    }
  }

  return <details>
    <summary>Manual steps for {task.host}</summary>
    <ol>
      <li>Match the employer, title and posting ID. Check for a prior application.</li>
      <li>Handle sign-in and verification yourself. {task.step}</li>
      <li>Check your answers and files before submitting yourself. Record the application only after receipt.</li>
    </ol>
    <p>Optional browser review uses the public link and instructions below. Copying sends nothing.</p>
    <button type="button" className={s.btn} disabled={busy||dirty} onClick={copy}>Copy read-only checklist</button>
    {message?.prompt===task.prompt&&<p role="status">{message.text}</p>}
    <details><summary>Preview instructions</summary>
      <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{task.prompt}</p>
    </details>
  </details>
}
