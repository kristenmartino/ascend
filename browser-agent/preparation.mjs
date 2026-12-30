// Operator-side bridge. The writer sees career evidence, never the logged-in
// page or vault. The worker receives only a bound file on a reviewed field.
import {draftPacket,checkPosting} from './packet.mjs'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'

export function reviewedDraft({post,job,applicant,contact,scope,bundle}){
 checkPosting(post,job)
 if(scope.purpose!=='draft'||scope.approved!==true||scope.posting!==job.url||
   scope.title!==job.title||scope.reqId!==job.reqId||scope.mailbox!==applicant.email||
   !Number.isSafeInteger(scope.expires)||scope.expires<=Date.now())throw Error('Check draft scope')
 const packet=draftPacket(post,applicant,bundle.materials,contact,bundle.files)
 const pending=new Set()
 const expires=scope.expires
 const draft=structuredClone(packet)
 return {draft,select({view,field,kind}){
   if(Date.now()>=expires||view.review||view.applied||view.challenge||!view.intermediate||
      !view.fields.includes(field)||field.type!=='file'||field.filled||field.disabled||
      !Object.hasOwn(packet.documents,kind)||pending.has(kind))throw Error('Check document field')
   const document=packet.documents[kind]
   const data=bundle.files[document.name]
   if(!isDeepStrictEqual(draft,packet)||createHash('sha256').update(data).digest('hex')!==document.sha256||
     !isDeepStrictEqual(packet,draftPacket(post,applicant,bundle.materials,contact,bundle.files)))throw Error('Draft changed')
   pending.add(kind)
   return {kind:'file',id:field.id,label:field.label,type:field.type,document:{...document},value:data.toString('base64')}
 }}
}

// Reopen a previous version only with a fresh applicant and posting check.
// Saved answers remain suggestions. Never replay old field IDs or a grant.
import {draftStore} from './draft-store.mjs'
export async function storedPreparation(context,store=draftStore()){
 const {draftId,bundle}=context
 if(draftId&&bundle)throw Error('Choose one material version')
 const saved=draftId?await store.restore(context,draftId):null
 const chosen=saved?.bundle||bundle
 const binding=reviewedDraft({...context,bundle:chosen})
 const output=saved?{...chosen,resume:saved.resume,coverLetter:saved.coverLetter,research:saved.research,trace:saved.trace}:chosen
 const fields=saved?.answers??context.fields??[]
 // Persist before returning the first file, even if the portal never saves.
 const id=draftId||await store.save(context,output,{fields})
 return {...binding,id,answers:fields,saveReview:async text=>store.save(context,output,{fields,review:text})}
}
