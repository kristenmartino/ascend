import {PDFDocument,StandardFonts,rgb} from 'pdf-lib'

// A short display label for similar postings. Never use a filename as evidence of approval.
export function filename(d,kind){
  const part=(s,n)=>String(s||'').replace(/[^A-Za-z0-9-]+/g,'_').slice(0,n).replace(/^_+|_+$/g,'')
  let tag=0
  for(const c of JSON.stringify([d.company,d.title,d.reqId,d.url]))tag=(Math.imul(31,tag)+c.charCodeAt(0))>>>0
  const suffix='_'+tag.toString(36)+'_v'+d.version
  const name=[part(d.first,14),part(d.last,16),kind==='resume'?'Resume':'Cover_Letter',
    part(d.company,20),part(d.title,24)].filter(Boolean).join('_')
  return name.slice(0,110-suffix.length)+suffix+'.pdf'
}

export async function makePdf(d,kind='resume'){
  const pdf=await PDFDocument.create({updateMetadata:false}) // Keep the reviewed document stable across reopens.
  const regular=await pdf.embedFont(StandardFonts.Helvetica)
  const strong=await pdf.embedFont(StandardFonts.HelveticaBold)
  const ink=rgb(.10,.17,.21),accent=rgb(.03,.33,.30)
  const letter=kind==='coverLetter'
  const head=d.resume.trim().split(/\r?\n/).slice(0,3)
  const source=(letter?head.join('\n')+'\n\n'+d.coverLetter:d.resume).trim()
  if(!source||source.length>30000)throw Error('Check the length of the application document.')
  pdf.setTitle([d.first,d.last,letter?'Cover letter':'Résumé',d.company].join(' - '))
  pdf.setAuthor(d.first+' '+d.last)
  const wrap=(s,font,size,w)=>{
    const lines=[]
    let row=''
    for(const word of s.split(/\s+/)){
      if(row&&font.widthOfTextAtSize(row+' '+word,size)>w){lines.push(row);row=''}
      for(const c of (row?' ':'')+word){
        if(font.widthOfTextAtSize(row+c,size)>w){lines.push(row);row=''}
        row+=c
      }
    }
    if(row)lines.push(row)
    return lines
  }
  function layout(base){
    const rows=[]
    let gap=0
    const lines=source.split(/\r?\n/).map(x=>x.trim())
    for(const [i,s] of lines.entries()){
      if(!s){gap=base*.68;continue}
      const name=i===0,contact=i>0&&i<3,section=!letter&&i>=3&&s.length<92&&/^[A-Z]/.test(s)&&s===s.toUpperCase()
      const bullet=/^([•-])\s/.test(s)
      const employer=!letter&&!contact&&!name&&!section&&!!gap&&!bullet&&/\s\|\s.*\d{4}/.test(lines[i+1]||'')
      const size=name?19:contact?9.3:section?base+.5:base
      const font=name||section||employer?strong:regular
      const leading=size*(letter?1.43:1.22)
      const top=gap+(section?3:0)+(bullet?1:0)
      const parts=wrap(s,font,size,bullet?508:520)
      rows.push({parts,size,font,leading,top,bullet,section,name,contact,employer,
        height:top+leading*parts.length+(section?5:0),keep:section||employer||(!letter&&/\s\|\s.*\d{4}/.test(s))})
      gap=0
    }
    return rows
  }
  const choices=letter?[11.5,11,10.5]:[10.8,10.5,10.2,10,9.8]
  const sets=choices.map(layout)
  const total=rows=>rows.reduce((sum,r)=>sum+r.height,0)
  const rows=sets.find(r=>total(r)<=710)||sets[0]
  let page=pdf.addPage([612,792]),y=752
  const count=total(rows)>710?Math.ceil(total(rows)/675):1
  let remaining=total(rows)
  for(const [i,r] of rows.entries()){
    let needed=r.height,k=i
    while(rows[k]?.keep&&rows[++k])needed+=rows[k].height
    const balance=count===2&&pdf.getPageCount()===1&&y<345&&remaining<640&&r.top>4&&!rows[i-1]?.keep
    if(y-needed<38||balance){page=pdf.addPage([612,792]);y=752}
    y-=r.top
    for(const [n,line] of r.parts.entries()){
      if(y-r.leading<36){page=pdf.addPage([612,792]);y=752}
      y-=r.leading
      page.drawText(line,{font:r.font,size:r.size,x:r.bullet&&n?56:46,y,color:r.name||r.section?accent:ink})
    }
    if(r.section){
      y-=5
      page.drawLine({start:{x:46,y:y+1},end:{x:566,y:y+1},thickness:.55,color:accent})
    }
    remaining-=r.height
  }
  return pdf.save()
}
