// Fictional controls only. All requests require external interception.
const url='https://fixture.invalid/fiction/jobs/105'
const docs={url,title:'Systems Analyst',company:'Fiction',version:1,reqId:'105',
  first:'Alex',last:'Test',email:'alex@example.invalid',phone:'2025550100',
  resume:'ALEX TEST\nalex@example.invalid | 2025550100\nExample\n\nEXPERIENCE\nWorked with fictional records.'}
const answers=['United States +1','Sample City, FL','Mapped returns.','Compared sample rows.','https://example.invalid/profile','No']
const positive='<main>Thank you for applying!</main>'
const negative='<main>Upload failed. No application was submitted.</main>'
const native='<h1>Systems Analyst</h1><form method="post" enctype="multipart/form-data">'+
  '<label>First name<input name="first" required></label><label>Last name<input name="last" required></label>'+
  '<label>Email<input type="email" name="contact" required></label><label>Upload resume<input type="file" name="resume" required></label>'+
  '<button type="submit">Submit application</button></form>'
function markup(mode){
  const complex=mode==='widgets'||mode.startsWith('dynamic')
  const literal=mode!=='widgets'
  const menu=(id,label,options)=>(complex?'<label for="'+id+'">'+label+'</label>':'<label>'+label)+(complex?'<div class="select__control"><span class="select__single-value"></span><input id="'+id+'" '+(literal?'name="'+id+'" ':'')+'role="combobox" aria-controls="menu-'+id+'" required></div><div id="menu-'+id+'" hidden>'+options.map(x=>'<div role="option">'+x+'</div>').join('')+'</div>':
    '<select id="'+id+'" name="'+id+'" required><option value=""></option>'+options.map(x=>'<option>'+x+'</option>').join('')+'</select></label>')
  const html='<h1>Systems Analyst</h1><form id="application-form" method="post" enctype="multipart/form-data">'+
    ['first_name','last_name','email','phone','resume'].map(k=>'<input name="'+k+'" id="'+k+'" required type="'+(k==='resume'?'file':'text')+'">').join('')+
    (mode==='dynamic-hidden'?'<input type="hidden" name="opaque" value="42">':'')+
    menu('country','Phone country code',['United States +1'])+
    (complex?menu('candidate-location','City',['Sample City, FL']):'<label>City<input id="city" name="city" required></label>')+
    '<label>Process example<textarea id="process" name="process" required></textarea></label>'+
    '<label>SQL example<textarea id="sql" name="sql" required></textarea></label>'+
    '<label>Profile link<input id="profile" name="profile" required></label>'+
    menu('question_1','Relocation',['Yes','No'])+
    '<button type="submit">Submit application</button></form>'
  return (mode==='stale'?positive:'')+html+'<script>('+script.toString()+')('+JSON.stringify(mode)+','+JSON.stringify(positive)+')</script>'
}
function script(mode,success){
  const form=document.forms[0]
  for(const input of form.querySelectorAll('[role=combobox]')){
    const menu=document.getElementById(input.getAttribute('aria-controls'))
    input.onkeydown=e=>{menu.hidden=e.key!=='ArrowDown'}
    for(const row of menu.children)row.onclick=()=>{
      input.value=row.innerText
      input.previousElementSibling.innerText=input.value
      menu.hidden=true
    }
  }
  if(mode==='early')form.querySelector('#resume').onchange=()=>fetch('/upload',{method:'POST',body:new FormData(form)}).catch(()=>{})
  form.onsubmit=async e=>{
    e.preventDefault()
    const data=new FormData(form)
    if(mode==='dynamic-id')data.set('question_1','option_2')
    if(mode==='answer')data.set('process','Altered answer.')
    if(mode==='extra')data.append('other','Extra')
    if(mode==='duplicate-key')data.append('process',data.get('process'))
    if(mode==='file'){
      const file=data.get('resume'),bytes=new Uint8Array(await file.arrayBuffer())
      bytes[0]^=1
      data.set('resume',new File([bytes],file.name,{type:file.type}))
    }
    const send=(path,body=data)=>fetch(path,{method:'POST',body}).then(r=>r.text()).catch(()=>'')
    if(mode==='two-stage'||mode==='dynamic-upload'){
      await send('/upload')
      data.set('resume','unbound-reference')
    }
    if(mode==='screen'){document.body.innerHTML=success;return}
    const html=await send(({wrong:'/other',telemetry:'/analytics',upload:'/upload'})[mode]||location.href,
      mode==='encoded'?'ok':data)
    if(mode==='duplicate')await send(location.href)
    if(mode==='late-render')await new Promise(resolve=>setTimeout(resolve,300))
    document.body.innerHTML=mode==='no-dom'?'':['normal','dynamic'].includes(mode)?html:success
    if(mode==='late'||mode==='late-render')setTimeout(()=>document.body.innerHTML+='<aside role="alert">Failed</aside>',580)
    if(mode==='navigate')history.pushState({},'','/thanks')
  }
}
export {url,docs,answers,positive,negative,native,markup}
