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
export function timeline(hub,row){
  const note=hub.get(noteKey(row))
  return matching(note,row,hub.owner)?note.events.map(e=>({label:(e.senderKnown===true?'':'Possible match · ')+kinds[e.kind],date:new Date(e.at).toISOString()})):[]
}
