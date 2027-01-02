// The same authenticated Supabase session as the workspace. Read-only on open.
// Confirm the stored envelope and both PDF digests before exposing any download.
const valid=ok=>{if(!ok)throw Error('Could not verify the saved application version.')}
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')
const idOK=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)
export async function openPacket(id,payload){
 valid(idOK(id)&&typeof payload==='string'&&await sha(new TextEncoder().encode(payload))===id)
 const {materials,answers,review,resume,coverLetter,files,research}=JSON.parse(payload)
 valid(materials?.status==='draft'&&materials.documents?.resume&&typeof materials.company==='string'&&
  typeof materials.title==='string'&&typeof review==='string'&&Array.isArray(answers)&&
  answers.every(a=>typeof a?.label==='string'&&typeof a.value==='string'))
 const documents=[]
 for(const [kind,d] of Object.entries(materials.documents)){
  valid(['resume','coverLetter'].includes(kind)&&/^[a-zA-Z0-9_-]+\.pdf$/.test(d.name))
  const bytes=Uint8Array.from(atob(files[d.name]),x=>x.charCodeAt(0))
  valid(bytes.length===d.bytes&&new TextDecoder().decode(bytes.slice(0,5))==='%PDF-'&&await sha(bytes)===d.sha256)
  documents.push({kind,name:d.name,bytes})
 }
 const sources=(research?.sources||[]).filter(s=>typeof s.note==='string'&&typeof s.url==='string'&&/^https:\/\//.test(s.url))
 return {id,materials,answers,review,resume,coverLetter,documents,sources}
}
export async function readLibrary({base,key},session,action,input,request=fetch){
 const owner=session?.user?.id
 valid(owner&&session.access_token)
 const headers={apikey:key,Authorization:'Bearer '+session.access_token}
 const options={headers,credentials:'omit',cache:'no-store',redirect:'error'}
 if(action==='approval'){
  valid(idOK(input.id)&&['check','continue','control','approve-once'].includes(input.action))
  const response=await request('/api/approved-draft',{...options,method:'POST',
   headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(input)})
  if(input.action!=='approve-once'&&response.status===403)return {state:'session'}
  valid(response.ok)
  return response.json()
 }
 if(action==='prepare'){
  const r=await request('/api/prepare-draft',{...options,headers:{...headers,'Content-Type':'application/json'},method:'POST',
   body:JSON.stringify({jobId:input.jobId,revision:input.revision,action:'prepare-private-draft'})})
  if(!r.ok)throw Error('Preparation stopped. Check the saved versions and AI usage before trying again.')
  const result=await r.json()
  valid(idOK(result.id))
  return result
 }
 valid(action==='open'?idOK(input):action==='list'&&Number.isSafeInteger(input)&&input>=0)
 const params=new URLSearchParams({owner_id:'eq.'+owner,...(action==='list'?
  {select:'owner_id,version_id,created_at,title,company,req_id',order:'created_at.desc,version_id.desc',limit:'50',offset:String(input)}:
  {select:'owner_id,version_id,payload',version_id:'eq.'+input})})
 const r=await request(base+'/rest/v1/application_drafts?'+params,{...options,signal:AbortSignal.timeout(20000)})
 if(!r.ok)throw Error('Private drafts unavailable. Check your connection and sign in again.')
 const rows=await r.json()
 valid(Array.isArray(rows)&&rows.every(row=>row.owner_id===owner&&idOK(row.version_id)))
 if(action==='list')return rows
 valid(rows.length===1&&rows[0].version_id===input)
 return openPacket(input,rows[0].payload)
}
