import {requireStep as need,normalize} from './observe.mjs'
import {hash} from '../review/material.mjs'

// Bind values to the observed controls, never to old DOM handles or page numbers.
export function identify(fields){
 const count=new Map()
 return fields.filter(f=>f.label||f.type!=='submit').map(f=>{
   const tag=hash([f.type,f.label,f.aid,!!f.required])
   const n=count.get(tag)||0
   count.set(tag,n+1)
   return {key:tag+'.'+n,f}
 })
}
export function summary(text,name){
 const match=text.match(/current step\s+\d+\s+of\s+\d+\s+Review\b([\s\S]*?)\s+Back\s+Submit(?: Application)?(?:\s|$)/i)
 need(match&&text.split(name).length===2&&match[1].includes(name)&&
    (match[1].match(/\.pdf\b/gi)||[]).length===1,'review')
 return hash(match[1].normalize('NFC').replace(/(\.pdf)\s+[0-9.]+\s*(?:KB|MB)\b/gi,'$1').replace(/\s+/gu,' ').trim())
}
function matches(f,v){
 if(typeof v==='boolean')return f.filled===v
 if(Array.isArray(v))return f.group.includes(v.at(-1))||f.selected===v.at(-1)
 if(/^dateSection/.test(f.aid)&&v&&f.selected)return Number(f.selected)===Number(v)
 if(f.type==='tel'&&v)return f.selected.replace(/\D/g,'')===v.replace(/\D/g,'')
 return f.selected===v
}
export function reviewedPlan(map,packet,resume=false,draftOnly=false){
 const doc=packet.materials.documents.resume
 const data=packet.files[doc.name],seen=new Set(),tried=new Set()
 need(map.version===1&&map.screens.length&&(draftOnly||map.summary)&&doc.bytes===Buffer.from(data,'base64').length&&
    hash(Buffer.from(data,'base64'))===doc.sha256,'document')
 let attached=false,pending
 return (s,last)=>{
  need(!last?.halt&&!last?.options&&!s.applied&&!s.challenge,'field')
  // A proposal can be discarded while the page settles. Only the executor
  // can attest that the previous control was actually used.
  const previous=pending
  pending=undefined
  if(previous&&!last?.changed){
   if(previous.kind==='file'||previous.kind==='fill'){
    need(last?.verified===previous.id,'readback')
    if(previous.kind==='file'){
     need(!s.review&&s.text.includes(doc.name)&&/successfully uploaded/i.test(s.text),'file')
     attached=true
    }else tried.add(previous.index+':'+previous.key)
   }else{
    need(last?.pressed===previous.kind,'readback')
    seen.add(previous.index)
   }
  }
  if(s.review){
   need(!draftOnly&&!s.invalid&&attached&&map.screens.every((v,i)=>v.transient||v.expand||seen.has(i))&&
    summary(s.text,doc.name)===map.summary,'review')
   return {kind:'final'}
  }
  if(!s.intermediate){
   need(!s.step&&!seen.size,'step')
   const labels=s.buttons.map(b=>normalize(b.label))
   if(resume){
    need(!labels.some(label=>['apply','apply manually','start your application'].includes(label)),'history_changed')
    return {kind:'resume'}
   }
   return {kind:labels.includes('apply manually')||labels.includes('start your application')?'begin':'open'}
  }
  const fields=identify(s.fields)
  const candidates=map.screens.flatMap((screen,index)=>screen.controls.length===fields.length&&
    fields.every(({key},i)=>key===screen.controls[i].key)?[index]:[])
  need(candidates.length===1,'form')
  const index=candidates[0],screen=map.screens[index]
  need(!seen.has(index),'repeat')
  const changes=[]
  for(const [i,{key,f}] of fields.entries()){
   const c=screen.controls[i],v=c.value
   const base={id:f.id,type:f.type,label:f.label}
   if(c.document){
    need(c.document==='resume'&&f.type==='file','file')
    if(!attached&&!screen.expand&&!screen.transient){
     need(!draftOnly||(!s.text.includes(doc.name)&&!/successfully uploaded|\.pdf\b/i.test(s.text)),'document')
     changes.push({kind:'file',...base,document:doc,value:data})
    }
    continue
   }
   if(matches(f,v))continue
   need(c.edit&&v!==false&&v!==''&&(!f.filled||f.selected===c.initial)&&
     !tried.has(index+':'+key),'changed')
   changes.push({kind:'fill',...base,previous:c.initial,value:v,confirmed:v===true,choice:c.choice,rank:c.rank,key})
  }
  const change=changes.sort((a,b)=>(a.rank??Infinity)-(b.rank??Infinity))[0]
  if(change){
    pending={kind:change.kind,index,key:change.key,id:change.id}
    return change
  }
  need(!screen.transient&&!s.invalid,'invalid')
  pending={kind:screen.expand?'add':'advance',index}
  return {kind:pending.kind}
 }
}
