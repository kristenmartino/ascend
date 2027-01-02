// Browser traffic filter for draft mode. No client for employer APIs.
import {sites} from '../accounts/portal.mjs'
import {requireStep as need} from '../executor/observe.mjs'
// Workday can supply context with a definition or the corresponding save.
// A query may describe an existing draft, never identify a different one.
function fieldContext(u){
 const keys=new Set()
 return u.search.length<=1024&&[...u.searchParams].every(([key,value])=>{
   const k=key.toLowerCase()
   if(keys.has(k)||!/^[\w.-]{1,64}$/.test(k)||!/^[\w.$,: -]{0,256}$/.test(value))return false
   keys.add(k)
   return !/submit|complete|confirm|withdraw|delete|finaliz|redirect|action|method|apply|finish|send|override|returnurl/i.test(k+' '+value)&&
     !/^(?:state|status|next|target|destination|url|id|.*(?:application|candidate|tenant|account|posting|requisition|record)(?:id|key|ref)?)$/.test(k)
 })
}
export function workdayDraft(scope){
 const {posting,home,portal,expires,reqId}=scope
 const hosts=sites(scope)
 const job=new URL(posting)
 need(scope.mode==='login'&&scope.purpose==='draft'&&scope.approved===true&&
   posting===job.origin+job.pathname&&job.origin===portal&&posting.startsWith(home+'/job/')&&
   /^[\w-]+$/.test(reqId)&&job.pathname.endsWith('_'+reqId)&&Number.isSafeInteger(expires),'destination')
 let opened=false,editable=false,record='',files=false,selected=false
 const id=/^[a-f0-9-]{24,48}$/i
 const pages=[posting,posting+'/apply',posting+'/apply/applyManually']
 // The careers site and Workday API tenant are different identifiers.
 const realm=job.hostname.split('.')[0]
 const root='/wday/cxs/'+realm+'/'
 const group='/wday/calypso/cxs/jobapplication/'+realm+'/'
 const key=job.pathname.split('/').at(-1)
 const allowedFields=new Set(['resumeattachments','workexperiences','education','educations','languages','certifications','websites','webaddresses',
   'workexperience','licensecertifications','professionalexperience','socialnetworkurls','additionalattachments','attachments','documents',
   'source','name','address','phonenumber','previousworker','emailaddress','socials','skills',
   'questionnaire','questionnaireresponse','primaryquestionnaire','termsandconditions','termslockmoment','uspersonalinfo','selfidentify'])
 function bind(k){
   if(!editable||!id.test(k)||record&&record!==k)return false
   record=k
   return true
 }
 function permits(url,method,top=false,explain=()=>{}){
   if(Date.now()>=expires||assessment&&!['GET','OPTIONS','HEAD'].includes(method))return false
   const u=new URL(url)
   if(u.username||u.password||u.port||u.protocol!=='https:')return false
   if(top)return method==='GET'&&pages.includes(u.origin+u.pathname)&&!u.search
   if(u.origin!==portal)return hosts.slice(1).includes(u.hostname)&&method==='GET'
   const p=u.pathname
   if(/submit|withdraw|delete|confirm|finaliz|completeapplication|password|createaccount|login|signout|%2f|%25/i.test(p))return false
   if(['GET','OPTIONS','HEAD'].includes(method))return true
   if(method==='POST'&&(/^\/cdn-cgi\/challenge-platform\//.test(p)||/\/(?:prompt|prompts|search|list|facets|options|lookup|suggestions|jobs)$/.test(p)))return true
   if(u.hash||!editable)return false
   // Definition is a read through POST. Workday may include locale or
   // context in the query and use an opaque questionnaire key.
   const prefix='/wday/calypso/cxs/common/'+realm+'/questionnaire/'
   if(p.startsWith(prefix)){
     const parts=p.slice(prefix.length).split('/')
     return !!record&&method==='POST'&&parts.length===2&&parts[1]==='definition'&&
       /^[A-Za-z0-9_$.-]{1,128}$/.test(parts[0])&&fieldContext(u)
   }
   if(p.startsWith(group)&&['POST','PUT','PATCH'].includes(method)){
     const [type,k,f,...more]=p.slice(group.length).split('/')
     if(more.length)return false
     if(type==='package')return !u.search&&!!record&&method==='PUT'&&id.test(k)&&f==='validate'
     if(type!=='jobapplication'||!allowedFields.has(f))return false
     if(!id.test(k)||record&&record!==k){
       explain(id.test(k)?'different draft':'unrecognized draft identifier')
       return false
     }
     if(u.search&&(!record||!fieldContext(u))){
       explain(record?'unsupported field context':'no bound draft')
       return false
     }
     if(u.search)explain('field context accepted')
     return bind(k)
   }
   if(u.search)return false
   if(files&&!selected&&record&&method==='POST'&&p==='/wday/calypso/cxs/common/'+realm+'/attachments'){
     selected=true
     return true
   }
   if(method==='POST'&&!opened&&p===root+'jobpostings/'+key+'/jobapplications'){
     opened=true
     return true
   }
   if(!['POST','PUT','PATCH'].includes(method))return false
   if(p.startsWith(root+'jobapplication/')){
     const [k,field,...more]=p.slice((root+'jobapplication/').length).split('/')
     return !more.length&&((method==='POST'&&field==='initialize')||
       (method==='PUT'&&['termsandconditions','uspersonalinfo'].includes(field)))&&bind(k)
   }
   return false
 }
 let until=0,consumed=false,assessment=false
 function instructionPath(url,explain=()=>{}){
     if(!record)return false
     const u=new URL(url)
     if(u.username||u.password||u.hash||u.origin+u.pathname!==portal+group+'jobapplication/'+record+'/inlineassessment'){
       explain('instruction record mismatch');return false
     }
     if(u.search&&(!fieldContext(u)||[...u.searchParams].some(pair=>/start|launch|answer|attempt|response|test|assessment/i.test(pair.join(' '))))){
       explain('instruction query mismatch');return false
     }
     return true
 }
 return {
   instructionPath,
   // The portal requests its inline instructions itself. A draft host can
   // opt in to one initialization for the already bound application. Never
   // infer the record from an assessment request or turn it into a sender.
   takeInstructions(url,method,explain=()=>{}){
     if(scope.delivery!==false||scope.instructions!==true||scope.verifyDraft||assessment||
       !editable||!record||files||Date.now()>=expires||method!=='POST'){
       explain('instruction scope mismatch');return false
     }
     if(!instructionPath(url,explain))return false
     // Authorization comes from the verified transition, before any test
     // interaction. Leave the portal's initialization data entirely opaque.
     // No new request is constructed. The first one closes all writes.
     assessment=true
     return true
   },
   armFinal(){
     need(scope.delivery===true&&!scope.verifyDraft&&record&&editable&&!files&&!until&&!consumed,'record')
     until=Math.min(expires,Date.now()+10000)
   },
   takeFinal(url,method){
     if(!until||consumed||Date.now()>=until||method!=='POST'||
       url!==portal+root+'jobapplication/'+record+'/finalize')return false
     consumed=true
     return true
   },
   permits,location:url=>permits(url,'GET',true),edit:resume=>{
   need(!editable,'used')
   editable=true
   opened=resume===true
 },reopen(){need(record&&editable&&!files,'record');opened=false},attachments:enabled=>{files=enabled===true;selected=false}}
}


// Optional telemetry can fail without invalidating an unrelated form edit.
export function telemetry(url,method){
 return method==='POST'&&/\/(?:diagnostics\/log\/(info|warn|error)\/|package\/[a-f0-9-]{24,48}\/trackdropoff$)/i.test(new URL(url).pathname)
}
