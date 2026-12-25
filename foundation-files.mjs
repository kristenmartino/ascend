// Browser-only extraction. Do not post documents or load external workers.
import {unzipSync,strFromU8} from 'fflate'
export async function resumeText(file){
  if(!file.size||file.size>5_000_000)throw Error('Choose a file up to 5 MB.')
  const data=new Uint8Array(await file.arrayBuffer())
  if(/\.docx$/i.test(file.name)){
    const files=unzipSync(data,{filter:f=>f.name==='word/document.xml'&&f.originalSize<=5000000})
    if(!files['word/document.xml'])throw Error('Missing or oversized Word text.')
    const xml=strFromU8(files['word/document.xml'])
    if(/<!DOCTYPE/i.test(xml))throw Error('Unsupported Word document.')
    const doc=new DOMParser().parseFromString(xml,'application/xml')
    const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
    return Array.from(doc.getElementsByTagNameNS(ns,'p'),p=>
      Array.from(p.getElementsByTagNameNS(ns,'t'),t=>t.textContent).join('')).join('\n')
  }
  if(!/\.pdf$/i.test(file.name))throw Error('Select DOCX or PDF files.')
  const pdf=await import('pdfjs-dist/build/pdf.mjs')
  pdf.GlobalWorkerOptions.workerSrc=new URL('./node_modules/pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString()
  const task=pdf.getDocument({data,isEvalSupported:false,useWorkerFetch:false,disableFontFace:true})
  try{
    const doc=await task.promise
    if(doc.numPages>20)throw Error('Choose a PDF with up to 20 pages.')
    const lines=[]
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i),content=await page.getTextContent()
      let line='',y
      for(const item of content.items){
        if(!('str' in item))continue
        if(line&&Math.abs(y-item.transform[5])>3){lines.push(line);line=''}
        y=item.transform[5]
        line+=item.str
        if(item.hasEOL){lines.push(line);line=''}
      }
      if(line)lines.push(line)
      page.cleanup()
    }
    if(!lines.join('').trim())throw Error('Choose a PDF with selectable text.')
    return lines.join('\n')
  }finally{await task.destroy()}
}
