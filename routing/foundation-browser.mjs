// Called only from the intercepted quote fixture with a fictional profile.
import assert from 'node:assert/strict'
import {zipSync,strToU8} from 'fflate'
import {PDFDocument} from 'pdf-lib'

export async function foundationBrowser(page,click,profile,readProfile){
  const lines=['ALEX TAYLOR','BI Developer','EXPERIENCE',profile.items[1].text,profile.items[0].text,'SKILLS','SQL','Private phrase']
  const xml='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+
    lines.map(x=>'<w:p><w:r><w:t>'+x+'</w:t></w:r></w:p>').join('')+'</w:body></w:document>'
  const docx=zipSync({'word/document.xml':strToU8(xml)})
  const pdf=await PDFDocument.create()
  const sheet=pdf.addPage()
  for(const [i,t] of ['ALEX TAYLOR','Implementation Consultant',profile.items[2].text,'SQL'].entries())
    sheet.drawText(t,{x:35,y:740-i*20,size:10})
  const encoded=await pdf.save()
  const input='dialog input[accept=".docx,.pdf"]'
  await page.$eval(input,(el,docs)=>{
    const dt=new DataTransfer()
    for(const [name,data] of docs)dt.items.add(new File([new Uint8Array(data)],name))
    el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}))
  },[['first.docx',[...docx]],['copy.docx',[...docx]],['second.pdf',[...encoded]],['empty.docx',[]]])
  await page.waitForFunction(()=>document.querySelector('dialog').innerText.includes('empty.docx'))
  await page.waitForFunction(()=>!document.querySelector('dialog').innerText.includes('Saving career profile'))
  const saved=readProfile()
  assert.deepEqual(saved.library.stars.slice(1).map(x=>x.family),['bi','delivery'])
  assert.doesNotMatch(JSON.stringify(saved),/Private phrase|first.docx|second.pdf/)
  await click('Generate application','dialog')
  await click('How Ascend built','dialog')
  const approach='dialog .foundation-approach'
  await page.waitForSelector(approach)
  await page.select(approach,'none')
  await page.waitForFunction(()=>document.querySelector('dialog').innerText.includes('Profile only.'))
  await page.select('dialog .foundation-select','1')
  await page.select(approach,'start')
  await page.waitForFunction(()=>document.querySelector('dialog').innerText.includes('Started from BI Developer'))
  const draft=await page.$eval('[aria-label="Résumé preview"]',el=>el.innerText)
  assert(!draft.includes('Private phrase'))
  assert(draft.indexOf('SKILLS')>draft.indexOf('EXPERIENCE'))
  assert.deepEqual(readProfile(),saved)
  console.log('Word, PDF, mixed failures, deduplication, generation and local overrides passed.')
}
