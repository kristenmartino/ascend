import {privateUsKey} from './private-us-key.mjs'

const fields=['workUS','sponsorUS']
const binary=value=>value==='Yes'||value==='No'
export const blankDefaults=()=>({workUS:'',sponsorUS:''})
export const validDefaults=value=>!!value&&Object.keys(value).length===2&&
  fields.every(key=>Object.hasOwn(value,key)&&(value[key]===''||binary(value[key])))

// Only these two editable choice groups are verified by the signed packet reader.
// Match the displayed meaning independently of group order. Never infer a value.
function slots(packet){
  const {draft,listing}=packet
  if(listing?.country!=='US'||!Array.isArray(draft?.questions))return []
  const matches=draft.questions.map(q=>privateUsKey(q.prompt))
  return matches.slice(0,2).map((key,i)=>{
    const q=draft.questions[i],options=packet.options?.[i]
    if(!Array.isArray(options)||options.length!==2||!options.includes('Yes')||!options.includes('No'))return ''
    return key&&matches.filter(k=>k===key).length===1&&q.required===true&&
      q.answer===''&&q.editable!==false&&q.disabled!==true&&
      (!q.country||q.country==='US')?key:''
  })
}
export function currentChoices(packet,answers){
  const out=blankDefaults()
  slots(packet).forEach((key,i)=>{if(key&&binary(answers[i]))out[key]=answers[i]})
  return out
}
export function newAnswers(packet,defaults){
  const answers=packet.draft.questions.map(q=>q.answer)
  if(!validDefaults(defaults))return answers
  slots(packet).forEach((key,i)=>{if(key&&binary(defaults[key]))answers[i]=defaults[key]})
  return answers
}
