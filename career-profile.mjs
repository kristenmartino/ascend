import {checkProfile} from './tailor.mjs'

const limit=1_000_000
const invalid=()=>Error('Could not verify the saved profile.')
const conflict=()=>Error('Your profile changed in another tab. Refresh the workspace before editing it again.')

export async function readProfileFile(file){
  if(!file?.size||file.size>limit)throw Error('Choose a nonempty Ascend profile up to 1 MB.')
  try{return checkProfile(JSON.parse(await file.text()))}
  catch{throw Error('Choose a valid Ascend-Profile.json file.')}
}

function encode(profile){
  if(profile===null)return null
  // Approved application references are rebuilt from the current workspace.
  const {references,foundationChoice,...source}=checkProfile(profile)
  const payload=JSON.stringify(source)
  if(new TextEncoder().encode(payload).length>limit)throw Error('This profile exceeds 1 MB.')
  return payload
}

function decode(row,owner,change){
  if(!row&&!change)return {profile:null,revision:0}
  if(!row&&change)throw conflict()
  if(row.owner_id!==owner||!Number.isSafeInteger(row.revision)||row.revision<1||
    (change&&(row.revision!==change.revision+1||row.payload!==change.payload)))throw invalid()
  let profile=null
  if(row.payload!==null){
    if(typeof row.payload!=='string'||new TextEncoder().encode(row.payload).length>limit)throw invalid()
    profile=checkProfile(JSON.parse(row.payload))
  }
  return {profile,revision:row.revision}
}

export async function accountProfile({base,key},auth,edit,request=fetch){
  const owner=auth?.user?.id
  if(!owner||!auth.access_token)throw invalid()
  const change=edit&&{revision:edit.revision,payload:encode(edit.profile)}
  if(change&&(!Number.isSafeInteger(change.revision)||change.revision<0))throw invalid()
  const method=!change?'GET':change.revision?'PATCH':'POST'
  const params=new URLSearchParams({select:'owner_id,payload,revision'})
  if(method!=='POST')params.set('owner_id','eq.'+owner)
  if(method==='PATCH')params.set('revision','eq.'+change.revision)
  const response=await request(base+'/rest/v1/career_profiles?'+params,{
    method,credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{apikey:key,Authorization:'Bearer '+auth.access_token,'Content-Type':'application/json',Prefer:'return=representation'},
    body:change?JSON.stringify({payload:change.payload,...(change.revision?{revision:change.revision+1}:{})}):undefined
  })
  if(response.status===409)throw conflict()
  if(!response.ok)throw invalid()
  const rows=await response.json()
  if(!Array.isArray(rows)||rows.length>1||rows.length===1&&!rows[0])throw invalid()
  return decode(rows[0],owner,change)
}

// Only the fictional, unconfigured development preview uses browser storage.
export function previewProfile(storage,edit){
  const key='ascend.preview.career-profile.v1'
  const current=decode(JSON.parse(storage.getItem(key)||'null'),'preview')
  if(!edit)return current
  if(current.revision!==edit.revision)throw conflict()
  const row={owner_id:'preview',revision:current.revision+1,payload:encode(edit.profile)}
  const next=decode(row,'preview')
  storage.setItem(key,JSON.stringify(row))
  return next
}
