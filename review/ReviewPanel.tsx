import CompletionView,{type Step} from '../CompletionView'
import {useRef,useEffect,useState} from 'react'
import {mount} from './panel.mjs'

export default function ReviewPanel({id,endpoint}:{id:string,endpoint:string|Function}){
  const [step,setStep]=useState<Step|null>(null)
  const latest=useRef(endpoint)
  latest.current=endpoint
  const box=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const host=box.current,root=document.createElement('div')
    host.replaceChildren(root)
    const request=typeof endpoint==='function'?async(action:string,key:string,input:any)=>{
      try{return await (latest.current as Function)(action,key,input,setStep,()=>root.isConnected)}
      finally{if(root.isConnected)setStep(null)}
    }:endpoint
    void mount(root,id,request)
    return ()=>{root.remove()}
  },[id])
  return <section aria-label="Application review">
    {step&&<CompletionView step={step}/> }
    <div className="reviewPacket" ref={box}/>
    <style>{'.reviewPacket{max-width:48rem;overflow-wrap:anywhere;font:16px/1.5 system-ui;color:inherit;padding:1rem}.reviewPacket :is(label,textarea,input,a,button){display:block;margin:.65rem 0;max-width:100%;box-sizing:border-box;font:inherit}.reviewPacket textarea{width:100%;padding:.65rem}.reviewPacket button{padding:.5rem .8rem}.reviewPacket [role=status]{font-weight:600}'}</style>
  </section>
}
