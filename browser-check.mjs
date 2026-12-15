// Synthetic browser integration test. Every request in this tab is intercepted.
// Neither a real applicant nor a live employer is used.
import {drive,inspectForm} from './employer-browser.mjs'
export async function browserCheck(browser){
  const page=await browser.newPage()
  const meta={url:'https://fixture.invalid/job/',number:'Test 101',title:'Reporting Analyst',provider:'brooksource',withLetter:false}
  const form='<h3>Reporting Analyst</h3><p>Test 101</p>'+
    '<form id="gform_8" method="post" action="/job/" enctype="multipart/form-data">'+
    '<input id="input_8_1_3" name="first" required><input id="input_8_1_6" name="last" required>'+
    '<input id="input_8_2" type="email" name="email" required><input id="input_8_3" name="phone" required>'+
    '<select id="input_8_4"><option>Yes</option></select><input id="input_8_5" name="file" type="file" required>'+
    '<button type="submit" id="gform_submit_button_8">Submit Application</button></form>'+
    '<script>document.querySelector("form").onsubmit=async e=>{e.preventDefault();const form=new FormData(e.target);if(form.get("email")!=="applicant@example.org"||form.get("file").size<600)return;const r=await fetch("/job/",{method:"POST",body:form});document.body.innerHTML=await r.text()}</script>'
  let count=0
  await page.setRequestInterception(true)
  page.on('request',request=>{
    if(request.url()!==meta.url)return void request.abort()
    const sent=request.method()==='POST'
    if(sent)count++
    void request.respond({contentType:'text/html',body:sent?'<div id="gform_confirmation_message_8">Thank you for applying!</div>':form})
  })
  await page.goto(meta.url,{waitUntil:'domcontentloaded'})
  const mismatch=await page.evaluate(inspectForm,{...meta,title:'Other role'})
  await page.evaluate(()=>document.querySelector('form').insertAdjacentHTML('beforeend','<input id="extra" required>'))
  const extra=await page.evaluate(inspectForm,meta)
  await page.evaluate(()=>document.querySelector('#extra').remove())
  const docs={first:'Alex',last:'Taylor',email:'applicant@example.org',phone:'2025550100',company:'Example',resume:'ALEX TAYLOR\napplicant@example.org | 202.555.0100\nExample\n\nEXPERIENCE\nReporting and dashboards.'}
  const result=await drive(page,meta,docs,async()=>{})
  return {mismatch:mismatch.reason,extra:extra.reason,count,result:result.reason}
}
