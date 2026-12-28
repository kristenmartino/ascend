import test from 'node:test'
import assert from 'node:assert/strict'
import {completeInView} from './completion-server.mjs'
import {viewStep} from './completion-frame.mjs'
import {media,readCompletion,stages,validFrame} from './completion-view.mjs'
import {createServer} from 'node:http'

const line=x=>JSON.stringify(x)+'\n'
const step=stage=>({type:'step',stage})
const result={type:'result',status:200,reason:'confirmed'}
const sequence=stages.map(step)
const read=rows=>readCompletion(new Response(rows.map(line).join('')),()=>{})
test('same response streams progress before the final result, without client controls',async()=>{
  let unblock
  const gate=new Promise(resolve=>{unblock=resolve})
  const server=createServer(async(req,res)=>{
    res.status=x=>{res.statusCode=x;return res}
    await completeInView(res,()=>assert.fail('real sender'),async()=>{
      await gate
      return {status:409,private:'forbidden'}
    })
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  try{
    const response=await fetch('http://127.0.0.1:'+server.address().port,{signal:AbortSignal.timeout(3500)})
    assert.equal(response.headers.get('content-type'),media+'; charset=utf-8')
    assert.match(response.headers.get('cache-control'),/no-store/)
    const seen=[]
    const r=await readCompletion(response,x=>{seen.push(x.number);unblock()})
    assert.deepEqual(seen,[1])
    assert.deepEqual(r,{status:409,reason:'stopped',preclaim:false})
  }finally{unblock();server.closeAllConnections();server.close()}
})
test('a complete form alone cannot mark an attempt confirmed',async()=>{
  assert.equal((await read([...sequence,result])).reason,'confirmed')
  for(const bad of [[...sequence],[result],[step('opening'),result],[...sequence,result,result],
      [...sequence,{...result,status:409}],[step('opening'),step('form'),step('attached'),result],
      [...sequence,{...result,status:422,reason:'stopped',preclaim:true}]]){
    await assert.rejects(read(bad))
  }
  assert.equal((await read([...sequence,{...result,reason:'uncertain'}])).reason,'uncertain')
})
test('fragmented response, truncated response and dropped connection',async()=>{
  const input=[...sequence,result].map(line).join('')
  function pieces(s){
    return new Response(new ReadableStream({start(c){
      for(const b of new TextEncoder().encode(s))c.enqueue(Uint8Array.of(b))
      c.close()
    }}))
  }
  assert.equal((await readCompletion(pieces(input),()=>{})).reason,'confirmed')
  await assert.rejects(readCompletion(pieces(input.slice(0,-1)),()=>{}))
  await assert.rejects(readCompletion(new Response(null),()=>{}))
})
test('an unrelated posting, untrusted document or wrong stage cannot start a sender',async()=>{
  const rows=[]
  await completeInView({setHeader(){},status(){},write:l=>rows.push(JSON.parse(l)),end(){}},
    ()=>assert.fail('unexpected delivery'),async send=>{
      await assert.rejects(send({twoStep:true,target:{provider:'greenhouse',url:'https://example.invalid/'}}))
      return {status:422,preclaim:true}
    })
  assert.deepEqual(rows,[step('opening'),{type:'result',status:422,reason:'stopped',preclaim:true}])
  assert.equal(validFrame('answers','data:image/svg+xml,test'),false)
  assert.equal(validFrame('attached','/9j/'+'A'.repeat(360000)),false)
  assert.equal(validFrame('checking','/9j/AAAA'),false)
})
test('human prompt, code, login, invalid field or navigation stops the view',async()=>{
  const url='https://example.invalid/'
  for(const kind of ['human','email','login','validation']){
    assert.equal(await viewStep({url:()=>url,evaluate:async()=>kind},url,assert.fail,'answers'),false)
  }
  assert.equal(await viewStep({url:()=>url+'other'},url,assert.fail,'form'),false)
})
test('an intervening challenge discards the private frame before output',async()=>{
  let step=0
  const page={url:()=>'/test',evaluate:async()=>['monitoring',{width:500},'human'][step++],screenshot:async()=>'/9j/AAAA'}
  assert.equal(await viewStep(page,'/test',assert.fail,'answers'),false)
})

test('only a definite pre-upload stop can report an unsupported verification step',async()=>{
  const rows=[]
  const res={setHeader(){},status(){},write:r=>rows.push(JSON.parse(r)),end(){}}
  await completeInView(res,()=>assert.fail('unexpected sender'),async()=>({
    status:422,preclaim:true,verificationRequired:true,details:'never send private text'
  }))
  const expected={status:422,reason:'stopped',preclaim:true,verificationRequired:true}
  assert.deepEqual(rows,[step('opening'),{type:'result',...expected}])
  assert.deepEqual(await read(rows),expected)
  const stop=rows[1]
  for(const bad of [{...stop,verificationRequired:false},{...stop,status:409},{...stop,preclaim:false}])
    await assert.rejects(read([rows[0],bad]))
  await assert.rejects(read([...sequence,stop]))
  await assert.rejects(read([...sequence,{...result,verificationRequired:true}]))
})
