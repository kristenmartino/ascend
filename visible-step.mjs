// Execute in the top document only. A script tag, an invisible badge, a
// marketing link to MyGreenhouse or a loading message is not a user task.
export function visibleStep(){
  const visible=el=>{
    if(!el||el.closest('[hidden],[inert],[aria-hidden="true"]')||
      !el.checkVisibility({visibilityProperty:true,opacityProperty:true}))return false
    const box=el.getBoundingClientRect()
    return box.width>=8&&box.height>=8
  }
  const nodes=s=>Array.from(document.querySelectorAll(s)).filter(visible)
  const text=el=>(el.innerText||'').replace(/\s+/g,' ').trim()
  const human=/verify (?:that )?you(?: are|.re) (?:a )?human|prove you(?: are|.re) human|complete (?:this |the )?(?:captcha|security check)|confirm you are not a robot/i
  const email=/verify (?:your )?email|check your (?:email|inbox)|(?:enter|type) (?:the |your )?(?:verification |security )?code|code (?:we )?(?:sent|emailed)/i
  const login=/sign in (?:with|to)|log in (?:with|to)|sign in to your account|account sign.in/i
  const sections=nodes('dialog[open],[role=dialog],[role=alertdialog],[role=alert],form')
  if(nodes('input[type=password]').length)return 'login'
  for(const node of sections){
    const words=text(node)
    const code=Array.from(node.querySelectorAll('input[autocomplete="one-time-code"],input[inputmode=numeric],input[type=text],input:not([type])'))
      .some(el=>visible(el)&&!el.disabled&&!el.readOnly)
    if(code&&login.test(words)&&email.test(words))return 'login'
    if(code&&email.test(words)&&
       (!node.matches('#application-form')||node.querySelector('input[autocomplete=one-time-code]')))return 'email'
    if(human.test(words)&&node.matches('dialog,[role=dialog],[role=alertdialog],[role=alert]')&&
      Array.from(node.querySelectorAll('button:not(:disabled),input[type=checkbox],iframe')).some(visible))return 'human'
  }
  for(const frame of nodes('iframe[title]')){
    const rect=frame.getBoundingClientRect()
    if(rect.width>120&&rect.height>90&&/recaptcha challenge|hcaptcha challenge|verification challenge|security challenge/i.test(frame.title))return 'human'
  }
  if(nodes('form :invalid[aria-invalid=true],form [aria-invalid=true]').length)return 'validation'
  return 'monitoring'
}
