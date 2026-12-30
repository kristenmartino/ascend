// Imported by the server handler only. The application user stays on the
// authenticated REST path for membership, the tracker and private history.
import postgres from 'postgres'

// Supabase public 2021 CA. Require both its chain and the exact pooler host.
export const ca="-----BEGIN CERTIFICATE-----\nMIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL\nBQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l\ndyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh\nc2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow\nazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD\nYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug\nUm9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW\nQyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q\nDmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2\nGtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi\ncvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4\nO4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt\nNaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX\nuXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt\naUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU\ntVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b\nVW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6\njB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx\nCea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2\nCMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P\no/bKiIz+Fq8=\n-----END CERTIFICATE-----\n"
const operations={
  delivery:{
    eighth_window:'job_key commitment action screen_at expected',eighth_start:'expected proposed entry',
    eighth_result:'entry',project_eighth:'expected proposed evidence',
    supervised_window:'job_key commitment action screen_at',supervised_start:'expected proposed entry',
    supervised_result:'entry',project_supervised:'expected proposed evidence',
    reconciled_window:'job_key commitment action screen_at',reconciled_start:'expected proposed entry',
    reconciled_result:'entry',project_reconciled:'expected proposed evidence',
    deferred_window:'job_key commitment action screen_at',deferred_start:'expected proposed entry',
    deferred_result:'entry',project_deferred:'expected proposed evidence',
    verified_window:'job_key commitment action',reserve_verified:'expected proposed entry pin',dispatch_verified:'attempt evidence',
    verified_result:'entry',project_verified:'expected proposed evidence',
    boundary_window:'job_key commitment action',reserve_boundary:'expected proposed entry pin',dispatch_boundary:'attempt evidence',
    boundary_result:'entry',project_boundary:'expected proposed evidence',
    single_window:'job_key commitment action',reserve_single:'expected proposed entry pin',dispatch_single:'attempt evidence',
    shared_delivery_context:'job_key expected',shared_delivery_prior:'job_key expected',
    delivery_pin:'',delivery_start:'attempt',delivery_head:'target',
    reserve_rechecked:'expected proposed entry pin',rechecked_current:'attempt',
    reserve_delivery:'expected proposed entry pin',authorize_delivery:'attempt evidence',
    delivery_result:'entry',project_reserved:'expected proposed evidence'
  },
  recovery:{
    recovery_start:'attempt',recovery_head:'target',decide_delivery:'expected entry',
    project_delivery:'expected proposed evidence'
  }
}
const types={screen_at:'bigint',commitment:'text',action:'text',job_key:'text',member_id:'uuid',target:'text',attempt:'uuid',expected:'integer',
  entry:'jsonb',proposed:'jsonb',pin:'uuid',evidence:'uuid'}
function refuse(){throw Error('Receipt storage unavailable')}

export function connection(base,mode,config,connect=postgres){
  if(!Object.hasOwn(operations,mode))refuse()
  const role='ascend_'+mode+'_runtime'
  let account
  try{account=JSON.parse(config)}catch{refuse()}
  if(!account||account.role!==role||!/^[a-z0-9]{20}$/.test(account.project)||
     base!=='https://'+account.project+'.supabase.co'||
     !/^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(account.host)||
     !/^[a-zA-Z0-9_-]{43}$/.test(account.password)||
     !Number.isSafeInteger(account.expires)||account.expires<=Date.now()+105000)refuse()
  const options={host:account.host,port:6543,database:'postgres',user:role+'.'+account.project,
    password:account.password,ssl:{ca,rejectUnauthorized:true,servername:account.host},
    max:1,prepare:false,fetch_types:false,connect_timeout:3,idle_timeout:5,
    onnotice:()=>{},debug:false}
  let client,closed=false
  async function close(){
    closed=true
    if(client)await client.end({timeout:0}).catch(()=>{})
  }
  async function run(callback,ms,mark){
    if(closed||!Number.isSafeInteger(ms)||ms<=0||ms>4000||account.expires<=Date.now())refuse()
    let timer,elapsed=false
    try{
      client??=connect(options)
      return await Promise.race([
        client.begin(async sql=>{
          const [row]=await sql`select session_user::text as login, current_user::text as acting`
          if(closed||row?.login!==role||row?.acting!==role)refuse()
          return callback(sql)
        }),
        new Promise((_,reject)=>{timer=setTimeout(()=>{elapsed=true;reject(Error())},ms)})
      ])
    }catch(error){
      // A timeout may hide a commit. Categorize it without retaining
      // the exception, SQL or data. Never retry a reservation.
      await close()
      if(mark)mark(elapsed?'db_deadline':error?.code==='57014'?'db_cancelled':
        error?.code==='55P03'?'db_locked':error?.code==='42501'?'db_access':
        error?.code==='P0001'?'db_refused':'db_unavailable')
      refuse()
    }finally{clearTimeout(timer)}
  }
  return Object.freeze({
    mode,expires:account.expires,close,
    ...(mode==='delivery'?{begin:async callback=>{
      let issue
      try{return await run(async tx=>{
        try{return await callback(tx)}catch(error){issue=error;throw error}
      },4000)}
      catch(error){throw issue??error}
    }}:{}),
    async call(operation,body,ms,mark){
      const allowed=operations[mode]
      if(typeof operation!=='string'||!Object.hasOwn(allowed,operation)||!body)refuse()
      const keys=('member_id '+allowed[operation]).trim().split(' ')
      if(keys.length!==Object.keys(body).length||keys.some(k=>!Object.hasOwn(body,k)||body[k]==null))refuse()
      // postgres.js serializes JSONB itself. A pre-encoded string would store
      // a scalar instead of the workspace or journal entry the RPC validates.
      const values=keys.map(k=>body[k])
      if(values.some((v,i)=>types[keys[i]]==='jsonb'&&
        (typeof v!=='object'||v===null||Array.isArray(v)||typeof v.toJSON==='function')))refuse()
      const slots=keys.map((k,i)=>'$'+(i+1)+'::'+types[k]).join(',')
      // Every identifier and cast comes from the allowlist. All data is bound.
      const statement='select to_jsonb(r) as value from (select * from public.'+operation+'('+slots+')) r limit 2'
      return run(async sql=>{
        const args=values.map((v,i)=>types[keys[i]]==='jsonb'?sql.json(v):v)
        const rows=await sql.unsafe(statement,args)
        if(!Array.isArray(rows)||rows.length>1)refuse()
        return rows[0]?.value
      },ms,operation==='eighth_start'?mark:undefined)
    }
  })
}
