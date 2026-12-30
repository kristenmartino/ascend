// Server-side draft binding, not a browser navigation permission or a send token.
// The verified posting supplies its requisition. Never guess one from a URL suffix.
import {createHash} from 'node:crypto'
export function checkPosting(post,job){
 const u=new URL(post.externalUrl)
 if(typeof post.externalUrl!=='string'||u.protocol!=='https:'||u.username||u.password||u.hash||
    post.externalUrl!==job.url||!post.title||post.title!==job.title||
    !job.company||post.company!==job.company||
    (post.reqId??'')!==(job.reqId??'')||post.canApply===false)throw Error('Check posting')
}
export function draftPacket(post,applicant,materials,contact,files){
 checkPosting(post,materials)
 if(materials.status!=='draft'||applicant.matches!==0||
    !Number.isSafeInteger(materials.profileRevision)||materials.profileRevision<1||
    +applicant.revision!==materials.profileRevision||!applicant.email||
    applicant.email!==contact['Email address']||!applicant.profile.contact.includes(applicant.email))throw Error('Check profile or history')
 const documents=materials.documents
 if(!documents?.resume||Object.keys(documents).some(k=>!['resume','coverLetter'].includes(k)))throw Error('Check documents')
 const names=new Set()
 for(const doc of Object.values(documents)){
   const data=files[doc.name]
   if(!/^[A-Za-z0-9_-]+\.pdf$/.test(doc.name)||names.has(doc.name)||
      !Buffer.isBuffer(data)||data.length!==doc.bytes||data.subarray(0,5).toString()!=='%PDF-'||
      createHash('sha256').update(data).digest('hex')!==doc.sha256)throw Error('Check document bytes')
   names.add(doc.name)
 }
 if(Object.keys(files).length!==names.size)throw Error('Unexpected document')
 return structuredClone({status:'draft',url:materials.url,reqId:materials.reqId,profileRevision:materials.profileRevision,documents})
}
