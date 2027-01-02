// Offline acceptance fixture, Node 24+. No server, credentials or sender.
// Only the records() client is production code. SQLite stands in for the
// private row key and a hypothetical server-only claim, not PostgreSQL RLS.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {Worker, isMainThread, workerData, parentPort} from 'node:worker_threads'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {records} from '../career-store.mjs'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'fictional-network-'))
  const file = join(dir,'records.db')
  const db = new DatabaseSync(file)
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
  db.exec(`
    create table drafts(owner_id text,record_key text,payload text,revision integer default 1,
      primary key(owner_id,record_key));
    create table claims(workspace text,person text,primary key(workspace,person));
  `)
  return {db,file}
}

// Simulate authenticated private REST responses. Never fall through to fetch.
function client(db,owner,fail='') {
  let writes=0
  const request = async (url,{method,body,headers})=>{
    const q = new URL(url).searchParams
    assert.equal(headers.Authorization,'Bearer fixture-'+owner)
    if(method!=='POST') assert.equal(q.get('owner_id'),'eq.'+owner)
    if(method==='GET') return Response.json(db.prepare(
      'select * from drafts where owner_id=? order by record_key limit ? offset ?'
    ).all(owner,Number(q.get('limit')),Number(q.get('offset'))))
    const data = JSON.parse(body)
    if(method==='PATCH') {
      const rev=Number(q.get('revision').slice(3))
      assert.equal(data.revision,rev+1)
      return Response.json(db.prepare(
        'update drafts set payload=?,revision=? where owner_id=? and record_key=? and revision=? returning *'
      ).all(data.payload,data.revision,owner,q.get('record_key').slice(3),rev))
    }
    assert.equal(method,'POST')
    assert.equal(data.length,1)
    writes++
    if(fail==='before' && writes===3) throw Error('interrupted')
    const rows=db.prepare(
      'insert into drafts(owner_id,record_key,payload) values(?,?,?) on conflict do nothing returning *'
    ).all(owner,data[0].record_key,data[0].payload)
    if(fail==='after' && writes===3) throw Error('ack lost')
    return Response.json(rows,{status:rows.length?201:409})
  }
  const api=change=>records({base:'https://fixture.invalid',key:'fixture'},
    {user:{id:owner},access_token:'fixture-'+owner},change,request)
  return Object.assign(api,{owner})
}

// Proposed create-only retry contract. Stable item keys and original payloads
// survive retries. Never overwrite a private draft edited in another session.
async function resume(api,batch,owner) {
  if(batch.owner!==owner || api.owner!==owner) throw Error('owner changed')
  const keys=new Set(), people=new Set()
  if(!batch.items.length || batch.items.length>10) throw Error('invalid batch')
  for(const {key,data} of batch.items) {
    if(!key || !data?.person || keys.has(key) || people.has(data.person))
      throw Error('invalid batch')
    keys.add(key)
    people.add(data.person)
  }
  function pending(rows) {
    const saved=new Map(rows.map(row=>[row.key,row]))
    return batch.items.filter(item=>{
      const prior=saved.get(item.key)
      if(!prior) return true
      if(prior.rev!==1 || !isDeepStrictEqual(prior.data,item.data)) throw Error('review conflict')
      return false
    })
  }
  // Validate the entire snapshot before writing. Recheck after writes to
  // detect interleaved edits. This is not a substitute for an atomic claim.
  const missing=pending(await api())
  for(const item of missing) await api([item])
  if(missing.length && pending(await api()).length) throw Error('incomplete retry')
}
const batch={owner:'candidate',items:Array.from({length:10},(_,i)=>({
  key:'v:item:fixture-'+i,data:{person:'contact-'+i,text:'draft '+i,ready:false}
}))}

if(!isMainThread) {
  const db=new DatabaseSync(workerData.file)
  db.exec('pragma busy_timeout=5000')
  const gate=new Int32Array(workerData.gate)
  parentPort.postMessage('waiting')
  if(Atomics.wait(gate,0,0,5000)==='timed-out') throw Error('race did not start')
  const {changes}=db.prepare('insert into claims values(?,?) on conflict do nothing')
    .run('workspace','canonical-contact')
  db.close()
  parentPort.postMessage({acquired:changes===1})
} else {
  for(const fail of ['before','after']) test('recover third write: '+fail,async t=>{
    const {db}=fixture(t)
    const owner=batch.owner
    await assert.rejects(resume(client(db,owner,fail),batch,owner),/interrupted|ack lost/)
    const reload=client(db,owner)
    assert.equal((await reload()).length,fail==='before'?2:3)
    await resume(reload,batch,owner)
    await resume(reload,batch,owner)
    assert.deepEqual(await reload(),batch.items.map(x=>({...x,rev:1})))
    assert.deepEqual(await client(db,'helper')(),[])
    await assert.rejects(resume(client(db,'helper'),batch,'helper'),/owner changed/)
    await assert.rejects(resume(client(db,'helper'),batch,owner),/owner changed/)
  })
  test('stale edits and retries preserve the winning text',async t=>{
    const {db}=fixture(t)
    const a=client(db,batch.owner), b=client(db,batch.owner)
    await resume(a,batch,batch.owner)
    const [old]=await b()
    await a([{...old,data:{...old.data,text:'new text'}}])
    await assert.rejects(b([old]),/Another tab/)
    await assert.rejects(resume(b,batch,batch.owner),/review conflict/)
    assert.equal((await b())[0].data.text,'new text')
  })
  test('partial retry after a full page detects changed payload at revision one',async t=>{
    const {db}=fixture(t)
    const api=client(db,batch.owner)
    const insert=db.prepare('insert into drafts(owner_id,record_key,payload) values(?,?,?)')
    for(let i=0;i<501;i++) insert.run(batch.owner,'p:fixture-'+i,'{}')
    await api([{...batch.items[0],data:{text:'different draft'}}])
    assert.equal((await api()).length,502)
    await assert.rejects(resume(api,batch,batch.owner),/review conflict/)
    assert.equal((await api()).at(-1).data.text,'different draft')
    assert.equal((await api()).length,502)
  })
  test('a conflict at the end prevents writes at the beginning of a retry',async t=>{
    const {db}=fixture(t)
    const api=client(db,batch.owner)
    const changed={...batch.items.at(-1),data:{text:'independent edit'}}
    await api([changed])
    await assert.rejects(resume(api,batch,batch.owner),/review conflict/)
    assert.deepEqual(await api(),[{...changed,rev:1}])
  })
  test('duplicate identities and item keys fail before a write',async t=>{
    const {db}=fixture(t)
    const api=client(db,batch.owner)
    const [a,b]=batch.items
    for(const duplicate of [{...a,key:b.key},{...b,key:a.key}]) {
      await assert.rejects(resume(api,{...batch,items:[a,duplicate]},batch.owner),/invalid batch/)
    }
    assert.deepEqual(await api(),[])
  })
  test('an edit during recovery survives and prevents a false success',async t=>{
    const {db}=fixture(t)
    const api=client(db,batch.owner)
    const [first]=await api([batch.items[0]])
    const competing={...first,data:{...first.data,text:'newer wording'}}
    let edited=false
    const interleaved=Object.assign(async change=>{
      if(change && !edited) {
        edited=true
        await api([competing])
      }
      return api(change)
    },{owner:batch.owner})
    await assert.rejects(resume(interleaved,batch,batch.owner),/review conflict/)
    assert.deepEqual((await api())[0],{...competing,rev:2})
  })
  test('duplicate create conflicts and leaves the existing private row intact',async t=>{
    const {db}=fixture(t)
    const api=client(db,batch.owner)
    await api([batch.items[0]])
    await assert.rejects(api([batch.items[0]]),/Another tab/)
    assert.deepEqual(await api(),[{...batch.items[0],rev:1}])
  })
  test('private keys alone allow the same person in both accounts',async t=>{
    const {db}=fixture(t)
    for(const owner of ['candidate','helper']) await client(db,owner)([batch.items[0]])
    assert.equal(db.prepare('select count(*) as n from drafts').get().n,2)
  })
  test('the real client rejects foreign-owner responses',async()=>{
    await assert.rejects(records({base:'https://fixture.invalid',key:'fixture'},
      {user:{id:'candidate'},access_token:'fixture'},null,
      async()=>Response.json([{owner_id:'helper',revision:1,record_key:'v:item:x',payload:'{}'}])),
    /Unable to verify/)
  })
  test('two independent writers racing for one workspace/contact yield one claim',async t=>{
    const {file}=fixture(t)
    const gate=new SharedArrayBuffer(4)
    let waiting=0
    const attempt=()=>new Promise((resolve,reject)=>{
      const worker=new Worker(new URL(import.meta.url),{workerData:{file,gate}})
      worker.on('error',reject)
      worker.on('message',msg=>{
        if(msg!=='waiting') return resolve(msg)
        if(++waiting===2) {
          const view=new Int32Array(gate)
          Atomics.store(view,0,1)
          Atomics.notify(view,0)
        }
      })
      worker.on('exit',code=>reject(Error('writer exited before result: '+code)))
    })
    const results=await Promise.all([attempt(),attempt()])
    assert.equal(waiting,2)
    assert.deepEqual(results.map(x=>x.acquired).sort(),[false,true])
  })
}
