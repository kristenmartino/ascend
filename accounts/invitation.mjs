// Server-only. Read a registration message after matching its metadata. The
// mail monitor never loads message bodies and cannot trigger account steps.
import {parse} from 'parse5'
import {incoming,address} from '../mail/message.mjs'
import {requireStep as need} from '../executor/observe.mjs'

function links(body){
 need(typeof body?.content==='string'&&body.content.length<250000,'email')
 const urls=new Set()
 function text(s){
   for(const url of s.match(/https:\/\/[^\s<>"'\]]+/g)??[])urls.add(url)
 }
 if(/^text$/i.test(body.contentType))text(body.content)
 else{
   need(/^html$/i.test(body.contentType),'email')
   function walk(node){
     if(['script','style','head','template'].includes(node.tagName))return
     if(node.tagName==='a'){
       const href=node.attrs.find(a=>a.name==='href')?.value
       if(href)urls.add(href)
       return
     }
     if(node.nodeName==='#text')text(node.value)
     for(const child of node.childNodes??[])walk(child)
   }
   walk(parse(body.content))
 }
 return [...urls]
}
export async function invitation(reader,scope,window){
 const {portal,tenant,mailbox,sender,subject,applicant}=scope
 const host=new URL(portal).hostname
 need(scope.mode==='register'&&scope.purpose==='registration'&&scope.approved===true&&Date.now()<scope.expires&&
   reader.owner===applicant&&reader.mailbox===mailbox&&sender===host.split('.')[0]+'@otp.workday.com'&&
   subject==='Verify your candidate account','origin')
 const match=m=>incoming(m,mailbox)&&m.toRecipients.length===1&&address(m.from)===sender&&
   address(m.sender)===sender&&m.subject===subject&&Date.parse(m.receivedDateTime)>=window.since&&
   Date.parse(m.receivedDateTime)<window.until
 const messages=(await reader.read(window)).filter(match)
 if(!messages.length)return []
 need(messages.length===1,'ambiguous')
 const [candidate]=messages
 const message=await reader.registrationMessage(candidate)
 need(match(message)&&message.id===candidate.id&&message.internetMessageId===candidate.internetMessageId&&
   message.receivedDateTime===candidate.receivedDateTime,'identity')
 const prefix=portal+'/'+tenant+'/activate/'
 const filtered=links(message.body).filter(value=>value.startsWith(prefix))
 need(filtered.length===1&&/^[\w-]{32,128}\/?$/.test(filtered[0].slice(prefix.length)),'destination')
 return [{...candidate,bodyPreview:filtered[0]}]
}
