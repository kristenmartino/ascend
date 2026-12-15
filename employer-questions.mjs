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
    const fieldset=el.closest('fieldset')
    const years=!lever&&el.type==='checkbox'&&/^question_\d+\[\]$/.test(name?el.name:'')&&fieldset?.id===el.name&&
      /^how many years\b/i.test(fieldset.querySelector('legend')?.innerText||'')
    const caption=(years?fieldset.querySelector('legend').innerText:lever?group:direct)||direct||el.placeholder
    const label=clean(caption)
    if(!years&&!el.required&&el.getAttribute('aria-required')!=='true'&&!/[✱*]\s*$/.test(caption||'')&&!el.closest('.required-field'))continue
    if(!name&&!lever&&el.getAttribute('aria-hidden')==='true'&&el.parentElement?.querySelector('input[role=combobox][id]'))continue
    if(!visible(el)&&el.type!=='file'&&el.type!=='radio'&&el.type!=='checkbox'&&!el.required)continue
    let kind=el.type,choices=[],members=[el]
    if(years){
      if(groups.has(el.name))continue
      groups.add(el.name)
      kind='range'
      members=controls.filter(n=>n.type==='checkbox'&&n.name===el.name&&n.closest('fieldset')===fieldset&&!n.disabled)
      choices=members.map(n=>clean(n.labels?.[0]?.innerText))
      if(members.length<2||choices.some(c=>!/^\d+(?:\s*[-–]\s*\d+|\+)?\s*(?:yrs?|years?)\b/i.test(c)))kind='checkbox'
    }else if(el.type==='radio'){
      if(groups.has(el.name))continue
      groups.add(el.name)
      members=controls.filter(n=>n.type==='radio'&&n.name===el.name&&!n.disabled)
      choices=members.map(n=>clean(n.labels?.[0]?.innerText||n.value))
    }else if(el.type==='select-one'){
      choices=[...el.options].filter(o=>!o.disabled&&o.value).map(o=>clean(o.textContent))
    }else if(el.getAttribute('role')==='combobox'){
      kind=el.id==='country'?'dial':el.id==='candidate-location'?'city':'combo'
    }
    const key=years?el.name:(name||'unidentified-'+fields.length)
    const blocked=!label||!name||el.readOnly||label.length>700||!['text','number','url','email','tel','textarea','radio','range','combo','city','dial','select-one'].includes(kind)
    fields.push({key,kind,label:kind==='dial'?'Phone country code':label.slice(0,700)||'Additional field',choices,blocked,limit:el.maxLength>0?el.maxLength:2500})
    handles.push({el,members})
  }
  if(fields.length>40)return {reason:'questions'}
  const set=(el,value)=>{
    const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value)
    el.dispatchEvent(new Event('input',{bubbles:true}))
    el.dispatchEvent(new Event('change',{bubbles:true}))
  }
  if(mode==='inspect'){
    for(const [i,q] of fields.entries()){
      if(q.kind==='dial')q.choices=['United States +1']
      if(q.choices.length!==new Set(q.choices).size)q.blocked=true
    }
    return {fields}
  }
  if(!approved||fields.length!==approved.fields.length)return {reason:'changed'}
  for(const [i,q] of fields.entries()){
    const before=approved.fields[i],value=approved.answers[i],{el,members}=handles[i]
    if(before.key!==q.key||q.label!==before.label||before.kind!==q.kind||!el.isConnected||q.blocked)return {reason:'changed'}
    const check=mode==='verify'
    if(['dial','city','combo'].includes(q.kind))continue
    if(q.kind==='radio'||q.kind==='range'){
      if(before.choices.join('\n')!==q.choices.join('\n'))return {reason:'changed'}
      const n=q.choices.indexOf(value)
      if(n<0||!members[n]||q.choices.filter(x=>x===value).length!==1)return {reason:'changed'}
      if(!check&&!members[n].checked)members[n].click()
      if(!members[n].checked||members.some((x,k)=>k!==n&&x.checked))return {reason:'questions'}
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
  for(const q of result.fields){
    if(q.kind!=='combo'||q.blocked)continue
    const options=await dropdown(page,q).catch(()=>[])
    if(!options.length||options.length>110||options.some(x=>!x||x.length>400)||new Set(options).size!==options.length){
      q.blocked=true
      q.problem='The employer dropdown did not return a unique list of choices.'
    }else q.choices=options
  }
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
  const selected=await checkDropdowns(page,answers,true)
  if(!selected)return {reason:'questions'}
  const result=await page.evaluate(questionControls,meta.provider,'fill',answers)
  if(!result?.ok)return {reason:result?.reason||'questions'}
  return {answers}
}

// Use native browser input. The Greenhouse menu mounts asynchronously and
// some hosts ignore a DOM-only keydown, particularly before hydration.
function comboState(id,action){
  const el=document.getElementById(id)
  if(!el||el.form!==document.querySelector('form#application-form')||el.getAttribute('role')!=='combobox'||el.disabled||el.readOnly)return null
  if(action==='focus'){
    el.scrollIntoView({block:'center'})
    el.focus()
    return document.activeElement===el
  }
  if(action==='blur'){el.blur();return true}
  if(action==='selected'){
    const control=el.closest('.select__control')||el.parentElement?.parentElement
    const chosen=control?.querySelector('.select__single-value,[class*="singleValue"],[class*="single-value"]')
    return (chosen?.innerText||control?.innerText||el.value||'').replace(/\s+/g,' ').trim()
  }
  const box=document.getElementById(el.getAttribute('aria-controls'))
  const rows=box?[...box.querySelectorAll('[role=option]')].filter(o=>o.getClientRects().length&&o.getAttribute('aria-disabled')!=='true'):[]
  return rows.map(o=>o.innerText.replace(/\s+/g,' ').trim())
}
function matches(kind,actual,expected){
  const normalize=s=>String(s||'').toLowerCase().trim().replace(/\s+/g,' ')
  const city=s=>normalize(s).replace(/,\s*(?:united states(?: of america)?|usa|us)$/,'').replace(/,\s*florida$/,', fl')
  if(kind==='city')return city(actual)===city(expected)
  if(kind==='dial')return normalize(actual).replace(/\s/g,'')===normalize(expected).replace(/\s/g,'')
  return actual===expected
}
async function dropdown(page,q,value){
  const state=action=>page.evaluate(comboState,q.key,action)
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  if(!await state('focus'))return []
  try{
    let options=[]
    for(let pass=0;pass<2;pass++){
      if(!await page.evaluate(id=>document.activeElement?.id===id,q.key))return []
      if(pass===0)await page.keyboard.press('ArrowDown')
      else{
        const el=await page.evaluateHandle(id=>document.getElementById(id),q.key)
        try{await el.asElement()?.click()}finally{await el.dispose()}
      }
      if(q.kind==='city'&&value&&pass===0)await page.keyboard.insertText(value)
      for(let k=0;k<(q.kind==='city'?22:8);k++){
        options=await state('options')||[]
        if(options.length&&(q.kind!=='city'||options.some(x=>matches(q.kind,x,value))))break
        await wait(75)
      }
      if(options.length||q.kind==='city')break
    }
    if(value===undefined)return options
    const indices=options.flatMap((o,i)=>matches(q.kind,o,value)?[i]:[])
    if(indices.length!==1)return []
    const ok=await page.evaluate((id,index,expected)=>{
      const input=document.getElementById(id)
      const box=document.getElementById(input?.getAttribute('aria-controls'))
      const row=box&&[...box.querySelectorAll('[role=option]')].filter(o=>o.getClientRects().length&&o.getAttribute('aria-disabled')!=='true')[index]
      if(!row||row.innerText.replace(/\s+/g,' ').trim()!==expected||row.closest('a,button,input'))return false
      row.click()
      return true
    },q.key,indices[0],options[indices[0]])
    if(ok)await wait(100)
    return ok?[value]:[]
  }finally{
    if(await page.evaluate(id=>document.activeElement?.id===id,q.key))await page.keyboard.press('Escape')
    await state('blur')
  }
}
export async function checkDropdowns(page,approved,fill=false){
  for(const [i,q] of approved.fields.entries()){
    if(!['dial','city','combo'].includes(q.kind))continue
    const value=approved.answers[i]
    const selected=async()=>matches(q.kind,await page.evaluate(comboState,q.key,'selected'),value)
    if(await selected())continue
    if(!fill||!(await dropdown(page,q,value)).length||!(await selected()))return false
  }
  return true
}
