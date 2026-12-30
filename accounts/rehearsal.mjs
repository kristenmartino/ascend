// Fully intercepted disposable account site. Independent browser processes
// must present matching credentials. No cookies are shared between phases.
import {readFile,writeFile} from 'node:fs/promises'
import {hash} from '../review/material.mjs'

export function portal(scope,path){
 const {home,portal,tenant,session}=scope
 const endpoint=portal+'/wday/'+tenant
 const email='<label>Email Address<input type=email id=address required></label>'
 const password='<label>Password<input type=password id=secret required></label>'
 const sign='<div role=dialog>'+email+password+'<button onclick="send(false)">Sign In</button><button onclick="create()">Create Account</button></div>'
 const create='<div role=dialog>'+email+password+'<label>Repeat<input type=password id=again></label><label>Accept terms<input type=checkbox id=terms></label><button onclick="send(true)">Create Account</button></div>'
 const html=`<button onclick="document.body.innerHTML=sign">Sign In</button>
  <script>const sign=${JSON.stringify(sign)}
  function create(){document.body.innerHTML=${JSON.stringify(create)}}
  async function send(newUser){
    if(newUser&&(!terms.checked||again.value!==secret.value))return
    const r=await fetch('${endpoint}/'+(newUser?'register':'login'),{method:'POST',body:JSON.stringify([address.value,secret.value])})
    document.body.innerText=await r.text()
  }</script>`
 return async req=>{
   const url=req.url()
   const reply=body=>req.respond({contentType:'text/html',body})
   if(url===home)return reply(html)
   if(url===endpoint+'/register'){
     await writeFile(path,hash(JSON.parse(req.postData())),{flag:'wx',mode:0o600})
     return reply('Check your email')
   }
   if(url===portal+'/'+tenant+'/activate/'+hash(session)){
     await writeFile(path+'.active',await readFile(path),{flag:'wx',mode:0o600})
     return reply('Account verified')
   }
   if(url===endpoint+'/login'){
     const input=JSON.parse(req.postData())
     return reply(hash(input)===await readFile(path+'.active','utf8')?input[0]+' Sign Out':'Incorrect')
   }
   return req.abort()
 }
}
