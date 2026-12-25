import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleProfile as profile} from './sample-data.mjs'
import {accountProfile,previewProfile,readProfileFile} from './career-profile.mjs'

const config={base:'https://ascend-test.invalid',key:'fixture'}
const auth={user:{id:'candidate'},access_token:'mock'}
const response=(value,status=200)=>new Response(JSON.stringify(value),{status})
const row={owner_id:'candidate',revision:1,payload:JSON.stringify(profile)}

test('load only the signed-in owner and distinguish missing from inaccessible or invalid',async()=>{
  const read=async(rows,status)=>accountProfile(config,auth,undefined,async(url,options)=>{
    const u=new URL(url)
    assert.equal(u.pathname,'/rest/v1/career_profiles')
    assert.equal(u.searchParams.get('owner_id'),'eq.candidate')
    assert.equal(options.method,'GET')
    assert.equal(options.cache,'no-store')
    assert.equal(options.headers.Authorization,'Bearer mock')
    return response(rows,status)
  })
  assert.deepEqual(await read([]),{profile:null,revision:0})
  assert.deepEqual(await read([row]),{profile,revision:1})
  await assert.rejects(read([],403))
  for(const rows of [null,[null],[row,row],[{...row,owner_id:'other'}],[{...row,payload:'{}'}],[{...row,revision:0}]]){
    await assert.rejects(read(rows))
  }
  await assert.rejects(accountProfile(config,null,undefined,()=>assert.fail()))
})

test('save once without owner override or derived references, then conditionally replace and remove',async()=>{
  let current
  const write=(profile,revision)=>accountProfile(config,auth,{profile,revision},async(url,options)=>{
    const query=new URL(url).searchParams
    const body=JSON.parse(options.body)
    assert.equal(options.method,revision?'PATCH':'POST')
    assert.equal(query.get('revision'),revision?'eq.'+revision:null)
    assert.equal(query.get('owner_id'),revision?'eq.candidate':null)
    assert(!('owner_id' in body))
    assert(!options.body.includes('derived-only'))
    if(!revision&&current)return response([],409)
    if(revision&&current.revision!==revision)return response([])
    current={owner_id:'candidate',revision:1,...body}
    return response([current])
  })
  assert.deepEqual(await write({...profile,references:['derived-only']},0),{profile,revision:1})
  await assert.rejects(write(profile,0),/another tab/)
  const newer={...profile,version:'fresh',memo:'ü'.repeat(200000)}
  assert.deepEqual(await write(newer,1),{profile:newer,revision:2})
  await assert.rejects(write(null,1),/another tab/)
  assert.deepEqual(await write(null,2),{profile:null,revision:3})
  assert.equal(current.payload,null)
  await assert.rejects(write(profile,2),/another tab/)
  assert.deepEqual(await write(profile,3),{profile,revision:4})
})

test('reject malformed files, oversized UTF-8 and unverified writes',async()=>{
  assert.deepEqual(await readProfileFile(new Blob([row.payload])),profile)
  for(const file of ['','{}','bad',JSON.stringify({...profile,note:'ü'.repeat(500000)})])
    await assert.rejects(readProfileFile(new Blob([file])))
  await assert.rejects(accountProfile(config,auth,{profile:{...profile,note:'ü'.repeat(500000)},revision:0},()=>assert.fail()),/1 MB/)
  for(const value of [{...row,owner_id:'another'},{...row,revision:2},{...row,payload:null}])
    await assert.rejects(accountProfile(config,auth,{profile,revision:0},()=>response([value])))
})

test('fictional preview uses its own key and retains revision across removal',()=>{
  const values=new Map()
  const store={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)}
  previewProfile(store,{revision:0,profile})
  assert.deepEqual(previewProfile(store),{profile,revision:1})
  assert.throws(()=>previewProfile(store,{revision:0,profile:null}))
  previewProfile(store,{revision:1,profile:null})
  assert.deepEqual(previewProfile(store),{profile:null,revision:2})
  assert.deepEqual([...values.keys()],['ascend.preview.career-profile.v1'])
})
