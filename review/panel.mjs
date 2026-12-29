const messages={
  history:'A prior attempt is unresolved. Sending is blocked. You can revise this draft. Verify the original outcome before sending.',
  duplicate:'An application or duplicate record exists. Check its receipt before proceeding.',
  held:'Submissions are paused. You can save and review changes.',
  locked:'An attempt is pending or unresolved. Check the application record. Do not resend.',
  document:'Select the requested PDF files and save again.',
  applicant:'Check the applicant name, email and phone, then reopen the review.',
  session:'Sign in as the applicant and reopen the record.',
  unsupported:'This form has no supported delivery connection. Keep the draft for manual review.',
  form:'The form check expired or is incomplete. Refresh the posting and compare the questions.',
  changed:'The contact, posting or form changed. Review and save a new version.',
  answers:'Check the required fields, choices and character limits.',
  expired:'The review expired. Reopen the latest materials.',
  stale:'The review no longer matches. Reopen the latest saved version.',
  connection:'Connection interrupted. Check the saved outcome before taking any other action.',
  integrity:'The saved file check failed. Compare against the original before saving a new version.',
  upload:'Attachment could not be verified. Check storage status before another review.',
  moving:'The submit button did not settle. Review the site layout and check the application record.',
  verification:'Applicant verification is required. Return to the attended session.',
  receipt:'Receipt unverified. Check the employer record. Do not resend.',
  prior:'The employer page indicates a previous application. Check that record.',
  closed:'The posting has closed. Keep this draft for your records.',
  tracking:'Receipt verified. The tracker still needs reconciliation. Do not resend.',
  verified:'Application receipt verified and recorded.',
  recorded:'A confirmed receipt already exists for this posting. Check the recorded application.',
  questions:'An answer did not match the employer field. Recheck the question and its choices.',
  missing:'Choose your files and enter the answers to save a draft.'
}
export async function mount(root,id,endpoint){
  const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text})
  const post=async(action,input)=>{
    if(typeof endpoint==='function')return endpoint(action,id,input)
    const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
      cache:'no-store',credentials:'same-origin',body:JSON.stringify({action,id,input})})
    const data=await response.json()
    if(!response.ok)throw Error(data.error)
    return data
  }
  const status=node('p')
  status.setAttribute('role','status')
  const notify=code=>{status.textContent=messages[code]||messages.connection}
  root.replaceChildren(status)
  let view
  try{view=await post('review')}catch(error){notify(error.message);return}
  const {packet,blocked,revision,token,until}=view
  const details=packet?.record||view
  const title=node('h2',packet?details.title+' · '+details.company:'New draft')
  root.prepend(title)
  if(packet){
    root.append(node('p','Saved draft · Version '+revision+' · '+details.url),node('p',Object.values(details.contact).join(' · ')))
  }
  const form=node('form'),files={},answers=[]
  for(const name of details.letter?['resume','coverLetter']:['resume']){
    const label=name==='resume'?'Résumé':'Cover letter'
    if(packet){
      const a=node('a','Review '+label.toLowerCase()+' PDF')
      a.download=label+'.pdf'
      a.href='data:application/pdf;base64,'+packet.files[name]
      form.append(a)
    }
    const field=node('label',packet?' Replace '+label.toLowerCase()+' (optional)':label+' PDF')
    const picker=node('input')
    if(typeof endpoint==='function')field.append(' · up to 100 KB')
    picker.type='file';picker.accept='application/pdf';picker.required=!packet
    files[name]=picker
    field.append(picker);form.append(field)
  }
  for(const [i,q] of details.questions.entries()){
    const label=node('label',q.label),input=node('textarea')
    input.required=true;input.value=packet?.answers[i]??'';input.rows=Math.max(2,Math.ceil(input.value.length/70))
    answers.push(input);label.append(input);form.append(label)
  }
  const save=node('button','Save draft')
  const send=node('button','Approve this version and submit once')
  send.type='button'
  const disable=()=>{send.disabled=true}
  form.addEventListener('input',disable)
  form.append(save)
  if(blocked)notify(blocked)
  else{
    form.append(node('p','Your résumé may be stored before the final submission.'),send)
    setTimeout(disable,Math.max(0,until-Date.now()))
  }
  form.onsubmit=async e=>{
    e.preventDefault()
    if(save.disabled)return
    disable();save.disabled=true
    try{
      const input={base:revision??view.base,answers:answers.map(a=>a.value),...packet?.files}
      for(const [name,picker] of Object.entries(files))if(picker.files.length){
        const file=picker.files[0]
        if(file.size>(typeof endpoint==='function'?100000:5250000))throw Error('document')
        const bytes=new Uint8Array(await file.arrayBuffer())
        input[name]=typeof bytes.toBase64==='function'?bytes.toBase64():btoa(Array.from(bytes,x=>String.fromCharCode(x)).join(''))
      }
      await post('save',input)
      await mount(root,id,endpoint)
    }catch(error){save.disabled=false;notify(error.message)}
  }
  send.onclick=async e=>{
    if(!e.isTrusted||send.disabled||blocked)return
    if(answers.some((a,i)=>a.value!==packet.answers[i])||Object.values(files).some(f=>f.files.length)){
      disable();notify('stale');return
    }
    disable();save.disabled=true
    for(const el of form.elements)el.disabled=true
    status.textContent='Checking the record and verifying the outcome…'
    try{notify((await post('approveOnce',{token,until,confirmed:true})).detail)}
    catch(error){notify(error.message)}
  }
  root.append(form)
}
