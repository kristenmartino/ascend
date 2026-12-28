// Send only paragraph locations and fixed categories, never a reviewer's prose.
const reasons=['history','ownership','result','company','condition','citation']
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))
export function validIssues(issues,n,copy=false){
 return Array.isArray(issues)&&issues.length>0&&issues.length<=n&&
   issues.every(i=>exact(i,['paragraph','reason'])&&Number.isInteger(i.paragraph)&&i.paragraph>=1&&i.paragraph<=n&&
    (copy?i.reason==='copy':reasons.includes(i.reason)))&&new Set(issues.map(i=>i.paragraph)).size===issues.length
}
export function diagnosed(unit,v){
 if(!exact(v,['part','supported','relevant','reason','quotes','issues'])||v.part!=='letter'||v.supported!==false||
    v.relevant!==true||!validIssues(v.issues,unit.passages.length)||typeof v.reason!=='string'||!v.reason.trim()||
    v.reason.length>1200||v.reason.toLowerCase().includes(unit.company.toLowerCase())||
    !exact(v.quotes,unit.records.map(e=>e.id)))return
 for(const e of unit.records){
   const q=v.quotes[e.id]
   if(typeof q!=='string'||q.trim().length<8||!e.text.includes(q))return
 }
 return v.issues
}
const words=s=>s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]
// Locate an overlap even when the existing twelve-word check spans paragraphs.
// Only the locations leave this function, including for the locally assembled PDF.
export function copiedParagraphs(parts,inputs){
 const tokens=parts.flatMap((p,i)=>words(p.text).map(word=>({word,paragraph:i+1})))
 const targets=new Set(),spans=new Set()
 for(const input of inputs){
   const source=words(input)
   for(let i=12;i<=source.length;i++)spans.add(source.slice(i-12,i).join(' '))
 }
 for(let i=12;i<=tokens.length;i++){
   const span=tokens.slice(i-12,i)
   if(spans.has(span.map(t=>t.word).join(' ')))for(const t of span)targets.add(t.paragraph)
 }
 return Array.from(targets,paragraph=>({paragraph,reason:'copy'}))
}
export function replaceParagraphs(original,issues,patch,field='letter'){
 if(!Array.isArray(patch)||patch.length!==issues.length)return
 const parts=original[field].slice()
 for(const {paragraph} of issues){
   const p=patch.find(r=>r?.paragraph===paragraph)
   if(!exact(p,['paragraph','text','ids'])||typeof p.text!=='string'||!words(p.text).length||
      words(p.text).join(' ')===words(parts[paragraph-1].text).join(' ')||
      !Array.isArray(p.ids)||!p.ids.every(id=>original.ids.includes(id)))return
   if(field==='summary'&&JSON.stringify(p.ids)!==JSON.stringify(parts[paragraph-1].ids))return
   parts[paragraph-1]={text:p.text,ids:p.ids}
 }
 return {...original,[field]:parts}
}
