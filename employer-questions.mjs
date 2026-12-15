import {createHash} from 'node:crypto'
import {accepts,currentProof,privateStep} from './screening.mjs'

// This function is serialized into the employer browser. The inspection
// branch reads labels and option text only. Opening a dropdown is safe here,
// selecting answers is isolated to the approved execution branch.
export async function questionControls(provider,mode='inspect',approved=null){
  const form=document.querySelector('form#application-form')
  if(!form)return {reason:'changed'}
  const lever=provider==='lever'
  const clean=s=>String(s||'').replace(/\s+/g,' ').replace(/[✱*]\s*$/,'').trim()
  const visible=e=>!!e?.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'
  const wait=ms=>new Promise(r=>setTimeout(r,ms))
  const fields=[],handles=[],groups=new Set()
  const basics=lever?['name','email','phone','resume']:['first_name','last_name','email','phone','resume','cover_letter']
  const controls=[...form.elements]
  for(const el of controls){
    const name=lever?el.name:el.id
    if(el.disabled||el.type==='hidden'||basics.includes(name)||!['INPUT','SELECT','TEXTAREA'].includes(el.tagName))continue
    const container=el.closest('li.application-question')
    const direct=el.labels?.[0]?.innerText||el.getAttribute('aria-label')||''
    const group=container?.querySelector('.application-label')?.innerText||container?.innerText.split('\n')[0]
    const caption=(lever?group:direct)||direct||el.placeholder
    const label=clean(caption)
    if(!el.required&&el.getAttribute('aria-required')!=='true'&&!/[✱*]\s*$/.test(caption||'')&&!el.closest('.required-field'))continue
    if(!name&&!lever&&el.getAttribute('aria-hidden')==='true'&&el.parentElement?.querySelector('input[role=combobox][id]'))continue
    if(!visible(el)&&el.type!=='file'&&el.type!=='radio'&&el.type!=='checkbox'&&!el.required)continue
    let kind=el.type,choices=[],members=[el]
    if(el.type==='radio'){
      if(groups.has(el.name))continue
      groups.add(el.name)
      members=controls.filter(n=>n.type==='radio'&&n.name===el.name&&!n.disabled)
      choices=members.map(n=>clean(n.labels?.[0]?.innerText||n.value))
    }else if(el.type==='select-one'){
      choices=[...el.options].filter(o=>!o.disabled&&o.value).map(o=>clean(o.textContent))
    }else if(el.getAttribute('role')==='combobox'){
      kind=el.id==='country'?'dial':el.id==='candidate-location'?'city':'combo'
    }
    const key=name||'unidentified-'+fields.length
    const blocked=!label||!name||el.readOnly||label.length>700||!['text','number','url','email','tel','textarea','radio','combo','city','dial','select-one'].includes(kind)
    fields.push({key,kind,label:kind==='dial'?'Phone country code':label.slice(0,700)||'Additional field',choices,blocked,limit:el.maxLength>0?el.maxLength:2500})
    handles.push({el,members})
  }
  if(fields.length>40)return {reason:'questions'}
  const list=el=>{
    const box=document.getElementById(el.getAttribute('aria-controls'))
    return box?[...box.querySelectorAll('[role=option]')].filter(n=>visible(n)&&n.getAttribute('aria-disabled')!=='true'):[]
  }
  const key=(el,key)=>el.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true}))
  const open=async(el)=>{
    el.focus()
    if(el.getAttribute('aria-expanded')!=='true')key(el,'ArrowDown')
    for(let i=0;i<8&&!list(el).length;i++)await wait(40)
    return list(el)
  }
  const set=(el,value)=>{
    const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value)
    el.dispatchEvent(new Event('input',{bubbles:true}))
    el.dispatchEvent(new Event('change',{bubbles:true}))
  }
  if(mode==='inspect'){
    for(const [i,q] of fields.entries()){
      if(q.kind==='dial')q.choices=['United States +1']
      if(q.kind==='combo'){
        const el=handles[i].el
        const options=await open(el)
        q.choices=options.map(e=>clean(e.innerText))
        key(el,'Escape');el.blur()
        if(!q.choices.length||q.choices.length>110||q.choices.some(x=>!x||x.length>320))q.blocked=true
        if(q.blocked)q.choices=[]
      }
      if(q.choices.length!==new Set(q.choices).size)q.blocked=true
    }
    return {fields}
  }
  if(!approved||fields.length!==approved.fields.length)return {reason:'changed'}
  const norm=s=>clean(s).replace(/\s+/g,' ').toLowerCase()
  const city=s=>norm(s).replace(/,\s*(?:united states(?: of america)?|usa|us)$/,'').replace(/,\s*florida$/,', fl')
  for(const [i,q] of fields.entries()){
    const before=approved.fields[i],value=approved.answers[i],{el,members}=handles[i]
    if(before.key!==q.key||q.label!==before.label||before.kind!==q.kind||!el.isConnected||q.blocked)return {reason:'changed'}
    const check=mode==='verify'
    if(['dial','city','combo'].includes(q.kind)){
      const match=s=>q.kind==='city'?city(s)===city(value):
        q.kind==='dial'?norm(s).replace(/\s+/g,'')===norm(value).replace(/\s+/g,''):norm(s)===norm(value)
      const selected=()=>el.closest('.select-shell')?.querySelector('[class*="single-value"],[class*="singleValue"]')?.innerText||el.parentElement?.parentElement?.innerText||el.value
      if(!check&&!match(selected())){
        await open(el)
        if(q.kind==='city')set(el,value)
        let options=[]
        for(let n=0;n<20;n++){
          options=list(el).filter(e=>match(e.innerText))
          if(options.length)break
          await wait(100)
        }
        if(options.length!==1)return {reason:'questions'}
        options[0].click()
        await wait(90)
        el.blur()
      }
      if(!match(selected()))return {reason:'questions'}
    }else if(q.kind==='radio'){
      const n=q.choices.indexOf(value)
      if(n<0||!members[n]||q.choices.filter(x=>x===value).length!==1)return {reason:'changed'}
      if(!check&&!members[n].checked)members[n].click()
      if(!members[n].checked)return {reason:'questions'}
    }else{
      const expected=q.kind==='select-one'?[...el.options].find(o=>!o.disabled&&clean(o.textContent)===value)?.value:value
      if(!expected)return {reason:'changed'}
      if(!check){set(el,expected);el.blur()}
      if(el.value!==expected||!el.validity.valid)return {reason:'questions'}
    }
  }
  return {ok:true}
}

export async function screenPage(page,meta){
  const result=await page.evaluate(questionControls,meta.provider)
  if(!result.fields)return result
  const questions=result.fields.map(q=>({...q,personal:privateStep(q.label)}))
  const digest=createHash('sha256').update(JSON.stringify([meta.url,meta.title,questions])).digest('hex')
  const blocked=questions.some(q=>q.personal)?'This form asks for a personal choice or acknowledgement. Review it on the employer site.':
    questions.some(q=>q.blocked)?'One or more required controls need a manual answer on the employer site.':''
  return {screen:true,questions,digest,at:Date.now(),blocked}
}
export async function fillScreen(page,meta,guard){
  const report=await screenPage(page,meta)
  const proof=meta.screen
  if(!currentProof(proof)||report.digest!==proof.digest||report.blocked||report.questions?.length!==proof.answers.length||
    !report.questions.every((q,i)=>accepts(q,proof.answers[i])))return {reason:'changed'}
  await guard()
  const answers={fields:report.questions,answers:proof.answers}
  const result=await page.evaluate(questionControls,meta.provider,'fill',answers)
  if(!result?.ok)return {reason:result?.reason||'questions'}
  return {answers}
}
