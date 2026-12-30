// Safe for display in a private archive. No email text, links or account details.
export const kinds=Object.freeze({
  confirmation:'Application confirmation',
  interview:'Interview invitation',
  assessment:'Assessment request',
  rejection:'Rejection',
  response:'Employer response to review'
})
export const noteKey=row=>'n:mail:'+row.key
export function matching(note,row,owner){
  return !!owner&&note?.owner===owner&&note.company===row.company&&note.title===row.title&&
    note.applied===row.applied&&note.ref===(row.ref??null)&&Array.isArray(note.events)&&
    note.events.every(e=>Object.hasOwn(kinds,e?.kind)&&/^[0-9a-f]{64}$/.test(e.id)&&
      Number.isSafeInteger(e.at)&&e.at>0&&e.at<8640000000000000)
}
// Only follow the archive's unique source/ID join. Never migrate the private
// note by title. Preserve both originals and deduplicate by message identity.
export function trails(hub,row){
  const direct=hub.get(noteKey(row))
  const saved=row.historyKey&&hub.get(row.historyKey)
  const linked=saved&&hub.get(noteKey({key:row.historyKey}))
  const conflict=row.linkConflict||row.actorConflict
  const history=saved&&{company:saved.company,title:saved.title,applied:saved.applied,ref:saved.ref}
  const valid=note=>!conflict&&matching(note,row,hub.owner)
  const matches=linked&&!conflict&&matching(linked,history,hub.owner)
  const primary=valid(direct)?direct:null
  return {primary,linked:matches?linked:null,changed:!!((direct&&!primary)||(linked&&!matches))}
}
export function timeline(hub,row){
  const {primary,linked}=trails(hub,row)
  const entries=new Map()
  for(const note of [primary,linked])for(const event of note?.events??[])entries.set(event.id,event)
  return [...entries.values()].sort((a,b)=>a.at-b.at).map(e=>({
    label:(e.senderKnown===true?'':'Possible match · ')+kinds[e.kind],date:new Date(e.at).toISOString()
  }))
}
