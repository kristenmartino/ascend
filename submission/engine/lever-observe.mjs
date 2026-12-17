// Serialized into the blank tab. No opening menus, cloning form controls,
// selected state, entered answers, files or hidden field values.
export function observeLever(url){
  const f=document.querySelector('form#application-form')
  if(!f||document.querySelectorAll('#application-form').length!==1||
    location.href!==url||f.action!==url||f.method!=='post')return {reason:'changed'}
  const shown=e=>{
    if(!e||!e.getClientRects().length||!e.offsetWidth||!e.offsetHeight||
       e.closest('[hidden],[inert],[aria-hidden=true i],[aria-disabled=true i]'))return false
    for(let p=e;p;p=p.parentElement){
      const s=getComputedStyle(p)
      if(s.display==='none'||s.visibility!=='visible'||s.contentVisibility==='hidden'||+s.opacity===0||
         s.clip!=='auto'||s.clipPath!=='none')return false
    }
    return true
  }
  const enabled=e=>shown(e)&&!e.matches(':disabled')&&!e.readOnly
  const norm=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
  const tidy=s=>s.replace(/\s+/g,' ').trim()
  const clean=s=>tidy(s).replace(/[✱*]\s*$/,'').trim()
  const safe=(s,n)=>s&&s.length<=n&&!/[\u0000-\u001f\u007f]/.test(s)
  const unique=a=>a.every(x=>x&&norm(x))&&new Set(a.map(norm)).size===a.length
  const caption=(node,control)=>{
    if(!shown(node))return ''
    const parts=[]
    function walk(parent){
      for(const child of parent.childNodes){
        if(child===control||child.nodeType===Node.COMMENT_NODE)continue
        if(child.nodeType===Node.TEXT_NODE){parts.push(child.data);continue}
        if(child.matches('br')){parts.push(' ');continue}
        if(!child.matches('span,strong,em,b,i,small,abbr,a')||!shown(child)||!walk(child))return false
      }
      return true
    }
    return walk(node)?tidy(parts.join('')):''
  }
  const direct=e=>e.labels?.length===1?caption(e.labels[0],e):''
  const container=e=>e.closest('li.application-question')
  const leverTitle=box=>{
    if(!box||!shown(box))return ''
    const labels=box.querySelectorAll('.application-label')
    if(labels.length)return labels.length===1?caption(labels[0]):''
    // Older Lever markup puts a plain prompt before the input wrapper.
    let text=''
    for(const n of box.childNodes){
      if(n.nodeType===Node.ELEMENT_NODE)break
      if(n.nodeType===Node.TEXT_NODE)text+=n.data
    }
    return tidy(text)
  }
  const widget='[role=combobox],[role=listbox],[aria-controls],[aria-expanded],[list],[contenteditable=true]'
  const dependency='[data-condition],[data-conditional],[data-depends-on],[data-dependent],[data-dependency],[data-conditional-logic],[data-show-if],.conditional,[onchange],[oninput],[aria-describedby]'
  const special='[data-verification],[data-sitekey],iframe,.g-recaptcha,.h-captcha,.cf-turnstile'
  const conditional=/\b(if|unless|when applicable|depending on|otherwise|only when)\b/i
  const controls=[...f.elements]
  if(controls.length>500)return {reason:'questions'}
  const metadata=[f.action,f.method,f.enctype,f.noValidate,f.target,document.querySelector('h2')?.innerText]
  const visible=[],reasons=new Set(),groups=new Set()
  const basics={name:['text'],email:['text','email'],phone:['text','tel'],resume:['file']}
  const required=(e,t)=>e.required||e.getAttribute('aria-required')==='true'||/[✱*]$/.test(t)||
    !!e.closest('.required-field,[role=radiogroup][aria-required=true]')
  const submit=f.querySelector('#btn-submit')
  if(!shown(f)||!shown(document.querySelector('h2'))||!submit||submit.type!=='submit'||
    !f.contains(submit)||submit.form!==f||submit.matches('[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate]'))
    return {reason:'changed'}
  const conditionalText=f.innerText.split('\n').filter(line=>conditional.test(line))
  metadata.push(conditionalText)
  if(conditionalText.length||f.querySelector('input[type=image],object,[role=radio],[role=checkbox]')||
    [...f.querySelectorAll('input,textarea,button,select')].some(n=>n.form!==f)||
    f.noValidate||f.target||f.querySelector('[hidden],[inert],[aria-hidden=true i],[disabled],[aria-disabled=true i]')||
    f.querySelector(dependency)||document.querySelector(special))reasons.add('unresolved')
  if(f.querySelector(widget))reasons.add('widget')
  for(const marker of document.querySelectorAll([widget,dependency,special].join(','))){
    metadata.push([marker.tagName,marker.id,marker.matches(widget),marker.matches(dependency),marker.matches(special),shown(marker)])
  }
  const counts=new Map()
  for(const e of controls){
    const {name,type}=e
    if(type==='hidden'){
      reasons.add(name==='selectedLocation'?'location-dependency':'unresolved')
      metadata.push(['hidden',name,e.id,e.matches(':disabled')])
      continue
    }
    const active=enabled(e)&&f.contains(e)
    metadata.push([name,e.id,type,active,e.matches(':disabled'),shown(e),e.readOnly,e.required,
      e.getAttribute('aria-required'),e.min,e.max,e.pattern,e.step,e.minLength,e.maxLength])
    if(!active){reasons.add('unresolved');continue}
    if(e.matches(widget)||e.closest('[role=combobox],[role=listbox]')){reasons.add('widget');continue}
    if(e===submit||e.tagName==='FIELDSET')continue
    if(!name||!e.matches('input,textarea,select')){reasons.add('unresolved');continue}
    const peers=controls.filter(n=>n.name===name)
    if(Object.hasOwn(basics,name)){
      if(!e.matches('input')||!basics[name].includes(type)||peers.length!==1||e.multiple)reasons.add('unresolved')
      continue
    }
    if(e.id&&document.querySelectorAll('#'+CSS.escape(e.id)).length!==1){reasons.add('ambiguous-group');continue}
    const li=container(e),radio=type==='radio'
    let raw=li?leverTitle(li):direct(e),choices=[],ids=[]
    if(li&&!radio&&e.labels?.length&&(!direct(e)||norm(clean(direct(e)))!==norm(clean(raw)))){
      reasons.add('ambiguous-group');continue
    }
    if(li&&[...li.querySelectorAll('input,textarea,select')].some(n=>n.type!=='hidden'&&n.name!==name)){
      reasons.add('ambiguous-group');continue
    }
    if(radio){
      if(groups.has(name))continue
      groups.add(name)
      const box=e.closest('fieldset')
      const legends=box?.querySelectorAll(':scope > legend')
      if(legends?.length){
        const title=legends.length===1?caption(legends[0]):''
        if(!title||(li&&norm(clean(raw))!==norm(clean(title)))){reasons.add('ambiguous-group');continue}
        raw=title
      }else if(!li){reasons.add('ambiguous-group');continue}
      if(peers.some(n=>n.type!=='radio'||!enabled(n)||!f.contains(n)||n.matches(widget)||
        container(n)!==li||n.closest('fieldset')!==box||!n.hasAttribute('value'))){
        reasons.add('ambiguous-group');continue
      }
      choices=peers.map(n=>clean(direct(n)))
      ids=peers.map(n=>n.getAttribute('value'))
    }else{
      if(peers.length!==1){reasons.add('ambiguous-group');continue}
      if(type==='select-one'){
        const options=[...e.options]
        // A disabled blank placeholder is not an answer. Do not inspect
        // the value of an invisible or disabled option to identify it.
        if(options.some(o=>o.closest('[hidden],[aria-hidden=true i],[inert],[aria-disabled=true i]')||
          [o,o.closest('optgroup')].filter(Boolean).some(n=>{
            const s=getComputedStyle(n)
            return s.display==='none'||s.visibility!=='visible'||+s.opacity===0||s.contentVisibility==='hidden'
          })||o.matches(':disabled')&&!o.matches('[value=""]'))){
          reasons.add('ambiguous-group');continue
        }
        const offered=options.filter(o=>!o.matches(':disabled')&&!o.matches('[value=""]'))
        choices=offered.map(o=>tidy(o.label))
        ids=offered.map(o=>o.getAttribute('value'))
      }else if(!['text','textarea','number','url','tel','email'].includes(type)||e.multiple){
        reasons.add('widget');continue
      }
    }
    const label=clean(raw),mandatory=peers.some(n=>required(n,raw))
    metadata.push([name,type,raw,mandatory,choices,ids])
    if(!mandatory){reasons.add('unresolved');continue}
    if(!safe(label,700)||choices.some(c=>!safe(c,400)||norm(c)===norm(label))||
      ((radio||type==='select-one')&&(ids.length<2||ids.length>110||!unique(ids)||!unique(choices)))){
      reasons.add('ambiguous-group');continue
    }
    if(conditional.test(label)||
       e.matches('[aria-label],[aria-labelledby]')||e.closest(dependency))reasons.add('unresolved')
    counts.set(norm(label),(counts.get(norm(label))||0)+1)
    visible.push({label,choices})
  }
  if(counts.size!==visible.length)reasons.add('ambiguous-group')
  return {metadata,visible:visible.filter(row=>counts.get(norm(row.label))===1),reasons:[...reasons].sort()}
}
