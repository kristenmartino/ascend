import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,createHash} from 'node:crypto'
import {Readable} from 'node:stream'
import {registerHooks} from 'node:module'
import {Sandbox} from '@vercel/sandbox'
import {viewerPort} from './viewer-port.cjs'
const origin='https://sb-test.vercel.run'
const key=()=>randomBytes(32).toString('hex')
const hash=s=>createHash('sha256').update(s).digest('hex')

async function fixture(t){
  let now=120000,calls=0,grant
  const listener=await viewerPort({origin,time:()=>now,readGrant:async()=>JSON.stringify(grant),
    display:async(cmd,current)=>{assert(current());calls++;return {attention:false,image:'/9j/QQ==',ignored:'never return'}}})
  t.after(()=>listener.close())
  const request=(path,token,body,options={})=>new Promise(resolve=>{
    const payload=JSON.stringify(body)
    const req=Object.assign(Readable.from([payload]),{method:options.method||'POST',url:path,
      headers:{'content-type':'application/json','sec-fetch-site':'same-origin','content-length':String(payload.length),
        origin,'x-ascend-view':token,...options.headers}})
    const headers={}
    let status=200
    listener.server.emit('request',req,{setHeader:(k,v)=>headers[k]=v,writeHead:v=>status=v,
      end:raw=>resolve({status,headers,body:raw&&path!=='/'?JSON.parse(raw):raw})})
  })
  function issue(){const ticket=key();grant={digest:hash(ticket),until:now+25000};return ticket}
  return {issue,request,calls:()=>calls,jump:n=>{now+=n},
    join:(ticket,options)=>request('/join',ticket,{type:'join'},options),
    view:(token,body={type:'read'})=>request('/view',token,body)}
}
test('temporary shell contains no grant or personal content and permits only the approved parent',async t=>{
 const f=await fixture(t),ticket=f.issue()
 const {body,headers}=await f.request('/',null,{}, {method:'GET'})
 assert.match(headers['Cache-Control'],/no-store/)
 assert.match(headers['Content-Security-Policy'],/frame-ancestors https:\/\/ascend\.kristenmartino\.ai;/)
 assert(!body.includes(ticket)&&!body.includes('__NONCE__'))
 assert.equal((await f.request('/?ticket=invalid',ticket,{})).status,403)
 assert.equal((await f.view(ticket)).status,403)
 for(const headers of [{origin:'https://other.invalid'},{'sec-fetch-site':'cross-site'},{'content-type':'text/plain'}])
   assert.equal((await f.join(ticket,{headers})).status,403)
 assert.equal(f.calls(),0)
})
test('one ticket wins a race and is invalid on replay, rotation and expiry',async t=>{
 const f=await fixture(t),ticket=f.issue()
 assert.equal((await f.join(key())).status,403)
 const pair=await Promise.all([f.join(ticket),f.join(ticket)])
 assert.deepEqual(pair.map(r=>r.status).sort(),[200,403])
 const {token}=pair.find(r=>r.status===200).body
 assert.equal((await f.view(token)).status,200)
 const next=await f.join(f.issue())
 assert.equal((await f.view(token)).status,403)
 assert.equal((await f.view(next.body.token)).status,200)
 const pending=f.issue()
 f.jump(25000)
 assert.equal((await f.view(next.body.token)).status,403)
 assert.equal((await f.join(pending)).status,403)
 assert.equal(f.calls(),2)
})
test('temporary command is limited to the original frame and rejects extra input',async t=>{
 const f=await fixture(t)
 const {token}=(await f.join(f.issue())).body
 const view=await f.view(token)
 assert.deepEqual(Object.keys(view.body).sort(),['attention','frame','image'])
 const frame=view.body.frame
 for(const bad of [{type:'submit'},{type:'read',url:origin},{type:'text',text:'x'},
   {type:'scroll',direction:'up',frame:key()},{type:'point',frame,x:4,y:-1},{type:'point',frame,x:960,y:1}])
   assert.equal((await f.view(token,bad)).status,403)
 const command={type:'scroll',direction:'down',frame}
 assert.equal((await f.view(token,command)).status,200)
 assert.equal((await f.view(token,command)).status,403)
 f.jump(-100)
 assert.equal((await f.view(token)).status,403)
 assert.equal(f.calls(),2)
})
test('renewal has no creation rights, checks session tags, clock, port and URL before issuing a digest',async t=>{
 const hook=registerHooks({resolve(s,ctx,next){
   if(s==='./greenhouse-menus.mjs'&&ctx.parentURL?.endsWith('/viewer-browser.mjs'))
     return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
       "export const boardMatches=s=>s==='https://fiction.invalid/role',reviewedBoard='test',reviewedQuestions='test'")}
   return next(s,ctx)
 }})
 let viewerBrowser
 try{({viewerBrowser}=await import('./viewer-browser.mjs'))}finally{hook.deregister()}
 const binding=key(),job={url:'https://fiction.invalid/role',company:'Evio',title:'Systems Analyst',reqId:'105'}
 let extra={},offset=0,digests=[],absent=false
 const create=t.mock.method(Sandbox,'create',async()=>{throw Error()})
 const get=t.mock.method(Sandbox,'get',async({name})=>{
   if(absent)throw {response:{status:404}}
   return {name,status:'running',persistent:false,tags:{mode:'ascend-viewer-v1',binding},routes:[{port:8080}],
     domain:()=>origin,timeout:900000,
     readFileToBuffer:async()=>Buffer.from(JSON.stringify({state:'ready',sender:'pre-navigation',at:Date.now()+offset})),
     writeFiles:async rows=>digests.push(JSON.parse(rows[0].content).digest),...extra}
 })
 const run=(change={})=>viewerBrowser({mode:'renew',binding,job,...change})
 for(const delta of [{url:origin},{mode:'click'},{binding:'x'},{job:{...job,reqId:'1'}}])
   assert.deepEqual(await run(delta),{state:'unavailable'})
 assert.equal(get.mock.callCount(),0)
 for(extra of [{readFileToBuffer:async()=>Buffer.from(JSON.stringify({state:'ready',at:Date.now()}))},{name:'other'},{tags:{mode:'ascend-live-v1',binding}},{persistent:true},{routes:[]},
   {routes:[{port:8081}]},{domain:()=>origin+'.example.org'},{timeout:900001}])
   assert.deepEqual(await run(),{state:'unavailable'})
 extra={};offset=-6100
 assert.deepEqual(await run(),{state:'unavailable'})
 assert.equal(digests.length,0)
 offset=0
 const r=await run()
 assert.equal(r.state,'ready')
 assert.deepEqual(digests,[hash(r.ticket)])
 absent=true
 assert.deepEqual(await run(),{state:'inactive'})
 assert(get.mock.calls.every(c=>c.arguments[0].resume===false))
 assert.equal(create.mock.callCount(),0)
})
