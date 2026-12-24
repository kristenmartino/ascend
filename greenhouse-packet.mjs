// Match the browser-generated upload and application before allowing either.
// Matching content alone is never evidence of employer acceptance.
import {boardMatches,reviewedBoard,reviewedQuestions} from './greenhouse-menus.mjs'
import {pairFor,pairLayout} from './greenhouse-pair.mjs'
import {currentProof} from './screening.mjs'
const uploadOrigin='https://grnhse-prod-jben-us-east-1.s3.amazonaws.com'
const ids=['9206342005','9206343005','9206143005','9206145005']
const keys=(obj,names)=>!!obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===names.length&&names.every(key=>Object.hasOwn(obj,key))
const empty=o=>o===null||o===false||o===''||!!o&&typeof o==='object'&&Object.values(o).every(empty)
const normalized=s=>s.replace(/\r\n/g,'\n')
export async function reviewedUpload(url,form,name,bytes){
  try{
    if(new URL(url).origin!==uploadOrigin||!name?.endsWith('.pdf')||!bytes?.length)return null
    const files=[...form].filter(([,v])=>typeof v!=='string')
    const key=form.get('key')
    if(files.length!==1||form.getAll('key').length!==1||typeof key!=='string'||!key||key.startsWith('/'))return null
    const file=files[0][1]
    if(file.name!==name||file.type!=='application/pdf'||file.size!==bytes.length||
      !Buffer.from(await file.arrayBuffer()).equals(Buffer.from(bytes)))return null
    // Keep this object in memory only. Compare the association without logging the URL.
    return {matches:(ref,filename)=>filename===name&&ref===uploadOrigin+'/'+key}
  }catch{return null}
}
// Unanswered optional questions must remain present and empty. In particular
// a Yes/No label can map to an option identifier rather than a boolean.
export function pairedAnswers(pair,questions,answers,values){
  const offset=pair.city?2:1
  if(!keys(values,pair.ids)||questions.length!==answers.length||answers.length!==pair.count)return false
  let next=offset
  for(const [priority,id] of pair.ids.entries()){
    const a=values[id],base=['question_id','priority']
    if(a?.question_id!==id||a.priority!==priority)return false
    const q=questions[next]
    if(!q||q.key!=='question_'+id+(q.kind==='range'?'[]':'')){
      if(!keys(a,base))return false
      continue
    }
    const value=answers[next++],options=pair.options[id]
    if(options){
      const selected=a.answer_selected_options_attributes
      const option=options[q.choices.indexOf(value)]
      if(!option||!keys(a,[...base,'answer_selected_options_attributes'])||!keys(selected,['0'])||
         !keys(selected[0],['question_option_id'])||selected[0].question_option_id!==option)return false
    }else if(q.kind==='combo'){
      if(!keys(a,[...base,'boolean_value'])||!['Yes','No'].includes(value)||a.boolean_value!==Number(value==='Yes'))return false
    }else if(!keys(a,[...base,'text_value'])||!value||normalized(a.text_value)!==normalized(value))return false
  }
  return next===answers.length
}
export function matchesApplication({destination,screen,contact,city,attachment,letterAttachment,questions},url,payload,hash=reviewedBoard){
 try{
   if(!currentProof(screen)||url!==destination.replace('https://job-boards.greenhouse.io/','https://boards.greenhouse.io/'))return false
   const pair=screen.letter===true?pairFor(destination):null
   if(pair){
     if(!pairLayout({url:destination,provider:'greenhouse'},{screen:true,letter:true,literalMultipart:false,digest:screen.digest,questions}))return false
   }else if(!boardMatches(destination,hash)||screen.digest!==reviewedQuestions||screen.answers.length!==6||screen.letter!==false)return false
   const [country,place,process,sql,link,work]=screen.answers
   const location=!pair||pair.city
   if(country!=='United States +1'||!pair&&!['Yes','No'].includes(work)||!/^\d{10}$/.test(contact.phone)||
      location&&(city.reviewed!==place||!city.label||![city.latitude,city.longitude].every(Number.isFinite)))return false
   const j=payload.job_application
   if(!keys(j,['first_name','last_name','email','phone','answers_attributes','demographic_answers',
     'data_compliance','attachments','from_job_board_renderer','employments',...(location?['location','latitude','longitude']:[]),
     ...(pair?['cover_letter_url','cover_letter_url_filename']:[]),'resume_url','resume_url_filename','educations','mapped_url_token','appcast_click_id','time_zone']))return false
   if(j.first_name!==contact.first||j.last_name!==contact.last||j.email!==contact.email||
      j.phone!=='+1'+contact.phone||location&&(j.location!==city.label||j.latitude!==String(city.latitude)||
      j.longitude!==String(city.longitude))||!attachment?.matches(j.resume_url,j.resume_url_filename))return false
   if(![j.demographic_answers,j.data_compliance,j.attachments,j.employments,j.educations].every(empty))return false
   const values=j.answers_attributes
   if(pair)return j.resume_url!==j.cover_letter_url&&j.resume_url_filename!==j.cover_letter_url_filename&&
     letterAttachment?.matches(j.cover_letter_url,j.cover_letter_url_filename)===true&&
     pairedAnswers(pair,questions,screen.answers,values)
   return keys(values,ids)&&ids.every((id,i)=>{
     const a=values[id],k=i===3?'boolean_value':'text_value'
     return keys(a,['question_id','priority',k])&&a.question_id===id&&a.priority===i&&
       (i===3?a[k]===Number(work==='Yes'):normalized(a[k])===normalized([process,sql,link][i]))
   })
 }catch{return false}
}
