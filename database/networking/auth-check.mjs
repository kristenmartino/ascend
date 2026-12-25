// Invoked only by verify-local.sh with a fresh disposable stack. Never log credentials.
import {randomBytes,randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {records} from '../../career-store.mjs'

const [port,project]=process.argv.slice(2)
let stage='local configuration'
function check(ok){ if(!ok) throw Error('check failed') }
async function run(){
  check(/^nettest[a-f0-9]{20}$/.test(project) && /^([34]\d{4})$/.test(port))
  check(process.env.DOCKER_CONTEXT==='desktop-linux' && !process.env.NODE_USE_ENV_PROXY)
  const base='http://127.0.0.1:'+port
  let source=''
  for await(const chunk of process.stdin){source+=chunk;check(source.length<131072)}
  const {API_URL,ANON_KEY:anon,SERVICE_ROLE_KEY:admin}=JSON.parse(source)
  check([base,base+'/'].includes(API_URL)&&anon&&admin&&anon!==admin)
  const db='supabase_db_'+project
  function sql(input){
    return execFileSync('docker',['exec','-i',db,'psql','-XqAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],
      {input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim()
  }
  check(sql('select count(*) from public.members;')==='0')
  check(sql('select count(*) from networking_private.permits;')==='0')
  const local=(url,opts)=> {
    check(new URL(url).origin===base)
    return fetch(url,{...opts,redirect:'error',signal:AbortSignal.timeout(10000)})
  }
  async function post(path,key,token,body){
    const res=await local(base+path,{method:'POST',headers:{apikey:key,
      Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)})
    check(res.ok)
    return res.json()
  }
  async function account(){
    const email=randomUUID()+'@example.invalid',password=randomBytes(32).toString('hex')
    const u=await post('/auth/v1/admin/users',admin,admin,{email,password,email_confirm:true})
    check(/^[a-f0-9-]{36}$/.test(u.id))
    async function login(){
      const auth=await post('/auth/v1/token?grant_type=password',anon,anon,{email,password})
      check(auth.user.id===u.id && auth.access_token)
      const call=(route,method,body)=>local(base+'/rest/v1/'+route,{method,
        headers:{apikey:anon,Authorization:'Bearer '+auth.access_token,'Content-Type':'application/json'},
        body:JSON.stringify(body)})
      return {id:u.id,login,
        badRevision:()=>call('career_records?record_key=eq.v:item:'+draftId,'PATCH',{revision:3}),
        rpc:(name,body)=>call('rpc/networking_'+name,'POST',body),
        rows:change=>records({base,key:anon},auth,change,local),
        claim:(p_permit,p_action='reserve')=>post('/rest/v1/rpc/networking_claim',anon,auth.access_token,{p_permit,p_action})}
    }
    return login()
  }
  stage='fictional sign-ins'
  const a=await account(),b=await account(),outsider=await account()
  sql("insert into public.members values ('"+a.id+"'),('"+b.id+"');")
  stage='private draft isolation'
  const draftId=randomUUID(),key='v:item:'+draftId
  const item=text=>({key,data:{text}})
  await a.rows([item('alpha')])
  await b.rows([item('beta')])
  check((await a.rows())[0].data.text==='alpha' && (await b.rows())[0].data.text==='beta')
  check((await outsider.rows()).length===0)
  stage='revision conflict returns 409 promptly'
  const conflict=await a.badRevision()
  check(conflict.status===409)
  stage='service-only contact policy and permit issuance'
  const person=randomUUID()
  const service=(name,body)=>post('/rest/v1/rpc/networking_'+name,admin,admin,body)
  const policy={p_contact:person,p_epoch:0,p_allowed:true}
  const epoch=await service('policy',policy)
  check(epoch===1)
  check(await service('policy',policy)===null)
  const permit=user=>service('issue',{p_member:user.id,p_item:key,p_revision:1,p_contact:person,p_epoch:epoch})
  const tokens=await Promise.all([permit(a),permit(b)])
  check(tokens.every(x=>typeof x==='string' && x.length===36) && tokens[0]!==tokens[1])
  check(await permit(a)===tokens[0])
  for(const name of ['policy','issue']){
    const body=name==='policy'?{...policy,p_epoch:1,p_allowed:false}:
      {p_member:b.id,p_item:key,p_revision:1,p_contact:person,p_epoch:epoch}
    const denied=await a.rpc(name,body)
    check([401,403,404].includes(denied.status))
  }
  stage='owner and outsider checks'
  check(await outsider.claim(tokens[0])==='unavailable' && await a.claim(tokens[1])==='unavailable')
  stage='race and retry after fresh sign-in'
  const results=await Promise.all([a.claim(tokens[0]),b.claim(tokens[1])])
  check(results.slice().sort().join(',')==='reserved,unavailable')
  const i=results.indexOf('reserved'), winner=await [a,b][i].login(), other=[a,b][1-i]
  check(await winner.claim(tokens[i])==='reserved')
  check(await winner.claim(tokens[i],'begin_handoff')==='handoff_started')
  check(await winner.claim(tokens[i],'begin_handoff')==='reconcile')
  check(await winner.claim(tokens[i],'cancel')==='reconcile')
  stage='revocation and retained uncertainty'
  sql("delete from public.members where id='"+winner.id+"';")
  check((await winner.rows()).length===0)
  check(await winner.claim(tokens[i])==='unavailable')
  check(await other.claim(tokens[1-i])==='unavailable')
  console.log('PASS disposable Auth, REST, owner isolation, reservation race, retry and revocation')
}
run().catch(()=>{console.error('FAIL '+stage);process.exitCode=1})
