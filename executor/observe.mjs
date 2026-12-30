// Read the current rendered controls. No positional selectors are carried across observations.
import {setTimeout as wait} from 'node:timers/promises'
import {hash} from '../review/material.mjs'
export class Halt extends Error {}
export function requireStep(ok,code='changed'){ if(!ok) throw new Halt(code) }
export const normalize=s=>s.normalize('NFKC').replace(/[✱*]|\(required\)/gi,'').replace(/\s+/g,' ').trim().replace(/:$/,'').toLowerCase()

// This function runs within Chromium. Keep any actual values in the verifier only.
export function inspect(){
  const visible=e=>e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&e.getClientRects().length>0
  const text=n=>{
    if(!n)return ''
    const clone=n.cloneNode(true)
    clone.querySelectorAll('input,textarea,select,script,style,button').forEach(x=>x.remove())
    return clone.textContent.trim().replace(/\s+/g,' ')
  }
  const label=e=>e.getAttribute('aria-label')||text(document.getElementById(e.getAttribute('aria-labelledby')))||text(e.labels?.[0])||e.placeholder||''
  const all=Array.from(document.querySelectorAll('input,select,textarea,button,[role=button],[contenteditable=true],[role=combobox]'))
  const nodes=[],buttons=[],rows=[],used=new Set()
  const gate=/\b(?:sign in to apply|log in to continue|verify you are human|security code|create an account|verification code)\b/i.test(document.body.innerText)
    ||Array.from(document.querySelectorAll('input[type=password],input[autocomplete=one-time-code],iframe')).some(visible)
  const modal=Array.from(document.querySelectorAll('dialog[open],[role=dialog],[aria-modal=true]')).find(visible)
  for(const e of all){
    // Many search inputs hide after selection. Bind a visible committed
    // sibling within that same value container, never an unrelated hidden input.
    const box=e.matches('input[role=combobox]')?e.closest('[class*="value-container"],[class*="valueContainer"]'):null
    const selected=box?.querySelectorAll('[class*="single-value"],[class*="singleValue"]')
    const rendered=selected?.length===1&&visible(selected[0])&&box.querySelectorAll('[role=combobox]').length===1
    if((!visible(e)&&!rendered)||used.has(e)||(modal&&!modal.contains(e)))continue
    const id=nodes.length
    const tag=e.tagName.toLowerCase()
    const toggle=e.matches('button[type=button][aria-pressed]')&&e.closest('[role=group]')
    const combo=e.matches('[role=combobox]')&&tag!=='select'
    if(toggle){
      const group=[...toggle.querySelectorAll('button[type=button][aria-pressed]')].filter(visible)
      const title=document.getElementById(toggle.getAttribute('aria-labelledby'))||toggle.parentElement?.querySelector(':scope > label')
      const name=toggle.getAttribute('aria-label')||text(title)
      const selected=group.filter(x=>x.getAttribute('aria-pressed')==='true')
      const choices=group.map(x=>x.innerText.trim())
      if(!name||group.length!==2||new Set(choices.map(x=>x.toLowerCase())).size!==2||
        !choices.every(x=>/^(yes|no)$/i.test(x))||selected.length>1)continue
      group.forEach(x=>used.add(x))
      rows.push({id,kind:'toggle',label:name,choices,value:selected[0]?.innerText.trim()||'',
        required:toggle.getAttribute('aria-required')==='true'||/[✱*]|required/i.test(name+' '+title?.className),
        disabled:group.some(x=>x.disabled||x.closest('a,[aria-disabled=true],[inert]')||x.hasAttribute('formaction'))})
      nodes.push(group);continue
    }
    if(!combo&&(tag==='button'||e.getAttribute('role')==='button'||['button','submit','image','reset'].includes(e.type))){
      buttons.push({id,label:(e.innerText||e.value||e.getAttribute('aria-label')||'').trim(),disabled:e.disabled||e.getAttribute('aria-disabled')==='true'})
      nodes.push([e]);continue
    }
    const kind=combo?'combo':tag==='select'?'select':e.type||'unknown'
    const group=kind==='radio'&&e.name?all.filter(x=>x.type==='radio'&&e.name&&x.name===e.name&&x.form===e.form&&visible(x)):[e]
    group.forEach(x=>used.add(x))
    const heading=e.closest('fieldset,[role=radiogroup]')?.querySelector('legend,[role=heading]')
    const name=kind==='radio'?text(heading)||e.closest('[role=radiogroup]')?.getAttribute('aria-label')||text(e.closest('[class*=question]')?.querySelector('[class*=label]')):label(e)
    const required=group.some(x=>x.required||x.getAttribute('aria-required')==='true')||/[✱*]|\(required\)/i.test(name)
    const choices=kind==='radio'?group.map(label):kind==='select'?Array.from(e.options).filter(o=>o.value&&!o.disabled).map(o=>o.text):[]
    const comboValue=()=>{
      const own=e.getAttribute('aria-valuetext')||e.value||(tag==='button'?e.innerText.trim():'')
      if(!selected?.length)return own
      if(!rendered)return null
      if(selected.length!==1||own)return null
      const item=selected[0],label=item.textContent.trim()
      // International telephone widgets may display only a shared prefix.
      // Require a unique country mark as well, within the committed selection.
      const flags=item.querySelectorAll('.iti__flag')
      if(label==='+1'&&flags.length===1&&flags[0].classList.contains('iti__us'))return 'United States +1'
      return label
    }
    const value=combo?comboValue():kind==='radio'?group.filter(x=>x.checked).map(label).join(''):
      kind==='select'?e.value&&e.selectedOptions[0]?.text:kind==='file'?e.files.length:kind==='checkbox'?e.checked:e.value
    rows.push({id,kind,label:name||'',required,choices,value,disabled:value===null||e.disabled||e.readOnly||e.multiple})
    nodes.push(group)
  }
  return {nodes,view:{gate,modal:!!modal,rows,buttons,url:location.href}}
}
export async function observe(page){
  const handle=await page.evaluateHandle(inspect)
  try{
    const view=await handle.evaluate(s=>s.view)
    requireStep(!view.gate,'verification')
    requireStep(view.rows.length<=256&&view.buttons.length<=256,'unsupported')
    const node=async(id,index=0)=>handle.evaluateHandle((s,i,k)=>s.nodes[i][k],id,index)
    const same=async()=>{
      const now=await page.evaluateHandle(inspect)
      try{
        return await handle.evaluate((s,n)=>JSON.stringify(s.view)===JSON.stringify(n.view)&&
          s.nodes.every((g,i)=>g.every((x,j)=>x===n.nodes[i]?.[j])),now)
      }finally{await now.dispose()}
    }
    return {view,node,same,close:()=>handle.dispose(),key:hash(view)}
  }catch(e){await handle.dispose();throw e}
}
export async function checkedClick(page,handle,current=async()=>true,beforePress=async()=>{}){
  for(let i=0;i<3;i++){
    await handle.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}))
    const point=()=>handle.evaluate(e=>{
      const b=e.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2
      if(!e.isConnected||e.disabled||!e.contains(document.elementFromPoint(x,y)))return null
      return {x,y}
    })
    const a=await point()
    if(!a){await wait(65);continue}
    await page.mouse.move(a.x,a.y)
    await wait(45)
    const b=await point()
    if(b&&a.x===b.x&&a.y===b.y){
      requireStep(await current())
      await beforePress()
      requireStep(await current())
      const end=await point()
      requireStep(end&&end.x===b.x&&end.y===b.y,'moving')
      await page.mouse.click(b.x,b.y)
      return
    }
  }
  throw new Halt('moving')
}
