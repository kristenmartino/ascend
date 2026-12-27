import {validText} from './letter-guide.mjs'
export async function readLetter(file){
  if(!file.size||file.size>5000000)throw Error('Choose a nonempty letter up to 5 MB.')
  let text
  if(/\.(txt|md)$/i.test(file.name))text=await file.text()
  else if(/\.(pdf|docx)$/i.test(file.name)){
    const {resumeText}=await import('../foundation-files.mjs')
    text=await resumeText(file)
  }else throw Error('Choose a DOCX, text PDF, TXT or Markdown file.')
  const body=text.replace(/\r\n?/g,'\n').trim()
  if(!validText(body,12000)||body.length<40||body.includes('\ufffd'))throw Error('Check that the text is readable and contains 40–12,000 characters.')
  return body
}
