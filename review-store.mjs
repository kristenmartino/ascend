// Personal review notes, never authority to dispatch. RLS supplies the owner on insert.
const unavailable='Could not verify your private record. Reopen the draft and check before trying again.'
const ensure=ok=>{if(!ok)throw Error(unavailable)}
export async function privateRecord({base,key},auth,current,name,decode,change,request=fetch){
  const owner=auth?.user?.id,token=auth?.access_token
  const active=()=>ensure(current()===true&&auth.user.id===owner&&auth.access_token===token)
  ensure(/^[a-zA-Z0-9_-]{1,128}$/.test(owner||'')&&token&&key&&new URL(base).origin===base&&base.startsWith('https://'))
  ensure(/^v:review2:(standing|attempt:[0-9a-f]{64})$/.test(name))
  async function call(table,params,method='GET',content){
    active()
    const headers={apikey:key,Authorization:'Bearer '+token}
    if(content)Object.assign(headers,{'Content-Type':'application/json',Prefer:'return=representation'})
    const r=await request(base+'/rest/v1/'+table+'?'+new URLSearchParams(params),{method,headers,
      body:JSON.stringify(content),credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)})
    ensure(!r.redirected&&(r.status===200||method==='POST'&&r.status===201)&&[null,'0'].includes(r.headers.get('age')))
    const rows=await r.json()
    active()
    ensure(Array.isArray(rows)&&rows.length<=1)
    return rows
  }
  async function member(){
    const rows=await call('members',{id:'eq.'+owner,select:'id',limit:'2'})
    ensure(rows[0]?.id===owner)
  }
  const select='owner_id,record_key,payload,revision'
  const filter={select,owner_id:'eq.'+owner,record_key:'eq.'+name}
  function readRow(row){
    ensure(row?.owner_id===owner&&row.record_key===name&&typeof row.payload==='string'&&
      Number.isSafeInteger(row.revision)&&row.revision>0&&row.revision<=2147483647)
    return {revision:row.revision,data:decode(JSON.parse(row.payload))}
  }
  const read=async()=>{const [row]=await call('career_records',{...filter,limit:'2'})
    return row===undefined?{revision:0,data:null}:readRow(row)}
  try{
    await member()
    const before=await read()
    await member()
    if(!change)return before
    const {revision}=before
    ensure(revision===change.revision&&revision<2147483647)
    const payload=JSON.stringify(decode(change.update(before.data)))
    const [written]=revision?
      await call('career_records',{...filter,revision:'eq.'+revision},'PATCH',{payload,revision:revision+1}):
      await call('career_records',{select},'POST',{record_key:name,payload})
    ensure(readRow(written).revision===revision+1&&written.payload===payload)
    const after=await read()
    ensure(after.revision===revision+1&&JSON.stringify(after.data)===payload)
    await member()
    active()
    return after
  }catch{throw Error(unavailable)}
}
