// Verified snapshots of one review. No profile, provider ID or document in the bundle.
export const pin='e63379e9d92aee07d4b47f4a0210e167bd74046517f2b0b2a01c29087012dfa6'
// An upgrade must be pinned alongside its exact PDF before the control is available.
export const replacement={source:'9758d0b28fae7fb56d62737265153b99d1a30a315d23da91e5355d75e8925ffc',pdf:'27857ba704f3d12dd1c279127f2e1fe212d30fa3dc5539b34da1708456eafa66',bytes:116570}
// Only the new PDF fingerprint and the unchanged ranges are public.
// Each triple is [new offset, prior offset, byte count]. All other bytes
// stay inside the existing encrypted, revision-checked review record.
export const intro={source:'0c78c74f30dcac68f11e30f76478cf66ea961c460097c822ec64d7c221fa0f1d',pdf:'655a82263f2e563d2890a3d6e0b4dd779ab36f1c8e7fd13faac9a2c20cf732f9',bytes:116970}
const spans=[[7181,7115,60434],[77540,77140,16553],[94750,94350,18427]]
// This successor is review-only. Reconstruct from the immutable private base,
// never from applicant data in a deployment or the prior decision.
export const training={source:'eb1f56027b6454ea37cae635a4468f3eea1af8f7d83689fe3841ef74290e9e7e',pdf:'d27f7f675a085aeb5f5fb4a6afeec2be10594f3e823409f70db9edfb59a80b14',bytes:118534}
const trainingSpans=[[14722,14102,7362],[22306,21686,464],[23136,22516,6395],[29753,29133,436],[30532,29912,3128],[33882,33262,329],[34457,33837,2532],[37211,36591,298],[37731,37111,6812],[44770,44150,444],[45562,44942,8609],[54453,53833,456],[54957,54337,269],[64596,63973,2815],[67628,67005,313],[78208,77251,11332],[89758,88801,620],[90426,89469,362],[90848,89891,2251],[93316,92359,291],[94264,93307,386],[94657,93700,517],[95307,94350,4736],[100191,99234,1301],[101494,100534,290],[102196,101236,611],[103802,102842,412],[114289,112485,292]]
export const hasReplacement=Boolean(replacement.source&&replacement.pdf&&replacement.bytes)
const check=ok=>{if(!ok)throw new Error('Review file mismatch')}
function exact(a,b){
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
  return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&exact(a[k],b[k]))
}
export async function sha(value){
  const input=typeof value==='string'?new TextEncoder().encode(value):value
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',input))
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
}
export async function openMaterials(file){
  check(file && file.size>0 && file.size<3000000)
  const obj=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()))
  check(obj?.kind==='ascend.private-packet.v1'&&exact(Object.keys(obj).sort(),
    ['draft','draftText','index','indexText','kind','listing','listingText','prompts','resumeBase64']))
  const {draftText,indexText,listingText,prompts,resumeBase64}=obj
  const raw=[draftText,indexText,listingText,prompts]
  check([...raw,resumeBase64].every(v=>typeof v==='string'&&v.length>0))
  const bytes=Uint8Array.from(atob(resumeBase64),c=>c.charCodeAt(0))
  const hashes=await Promise.all([...raw,bytes].map(sha))
  const source=await sha(JSON.stringify(hashes))
  check(source===pin||(hasReplacement&&source===replacement.source&&hashes[4]===replacement.pdf&&bytes.length===replacement.bytes))
  const [draft,index,listing]=raw.slice(0,3).map(x=>JSON.parse(x))
  // The approved correction uses this review's verified recipient address.
  // Existing original packets retain their own historical contact.
  if(source!==pin)check(await matchesRecipient(draft.contact?.email))
  check(exact(draft,obj.draft)&&exact(index,obj.index)&&exact(listing,obj.listing))
  check(draft.status==='local draft'&&draft.approval===false&&draft.submission===false&&
    draft.locationSelectionVerified===false&&draft.historyVerified===false&&
    index.kind==='local review only'&&index.sourceSHA256===hashes[0]&&index.visibleTextSHA256===hashes[3]&&
    index.completeForm===false&&index.submission===false&&index.approval===false&&
    index.ownerId===null&&index.workspaceJobId===null&&index.savedRevision===null&&index.selectedLocation===null)
  check(draft.role===listing.text&&draft.posting===listing.hostedUrl&&index.posting===draft.posting&&
    draft.destination===listing.applyUrl&&index.destination===draft.destination&&draft.destination===draft.posting+'/apply')
  check(exact(draft.resume,index.resume)&&draft.resume.bytes===bytes.length&&draft.resume.sha256===hashes[4]&&
    String.fromCharCode(...bytes.slice(0,5))==='%PDF-')
  check(draft.questions.length===4&&index.questions.length===4)
  const lines=prompts.split('\n')
  const notice=lines.find(line=>line.startsWith('We may use artificial intelligence'))
  check(notice)
  draft.questions.forEach((q,i)=>{
    const r=index.questions[i],pos=lines.indexOf(q.prompt)
    check(r.index===i&&r.prompt===q.prompt&&q.required&&r.required&&r.ownerConfirmedHere===false&&
      r.selection===null&&r.providerControl===null&&exact(r.visibleOptions,i<2?['Yes','No']:[])&&
      pos>0&&lines[pos+1]==='✱'&&typeof q.answer==='string')
    if(i<2){check(exact(lines.slice(pos+2,pos+4),r.visibleOptions));q.answer=''}
  })
  return {draft,listing,notice,bytes,source,options:index.questions.map(q=>q.visibleOptions)}
}
export function ready(answers,checks){
  return answers.length===4&&answers.slice(0,2).every(v=>v==='Yes'||v==='No')&&
    answers.slice(2).every(v=>typeof v==='string'&&v.trim()&&v.length<=5000)&&
    checks.length===3&&checks.every(v=>v===true)
}

// A packet can only be opened by its intended signed-in recipient.
// The deployment contains a one-way commitment, never the account address.
const recipient='95bd775b60cd8f04ace4b22fdb2703de82ad1edc56c2d1b05d9ed96b1b5621b8'
export async function matchesRecipient(email){
  return typeof email==='string'&&email.length>0&&
    await sha(JSON.stringify(['recipient.v1',pin,email.trim().toLowerCase()]))===recipient
}
export function assertReplacement(original,next){
  check(hasReplacement&&original.source===pin&&
    (next.source===replacement.source||next.source===intro.source&&next.draft.resume.sha256===intro.pdf||
      next.source===training.source&&next.draft.resume.sha256===training.pdf)&&
    original.draft.resume.sha256!==next.draft.resume.sha256)
  const {resume:oldResume,...prior}=original.draft
  const {resume:newResume,...updated}=next.draft
  // Both packets have already passed their exact source checks in openMaterials.
  check(typeof prior.contact?.email==='string'&&typeof updated.contact?.email==='string')
  const corrected={...prior,contact:{...prior.contact,email:updated.contact.email}}
  check(exact(corrected,updated)&&exact(original.listing,next.listing)&&
    exact(original.options,next.options)&&original.notice===next.notice)
}
export async function decision(owner,revision,answers,source=pin){
  check(owner&&Number.isSafeInteger(revision)&&revision>0&&ready(answers,[true,true,true]))
  return sha(JSON.stringify(['ascend.materials-only.v1',owner,source,revision,answers]))
}

export async function changedBytes(packet,file){
  return difference(packet,file,intro,spans)
}
export async function trainingBytes(packet,file){
  return difference(packet,file,training,trainingSpans)
}
async function difference(packet,file,version,ranges){
  check(packet.source===replacement.source&&file?.size===version.bytes)
  const bytes=new Uint8Array(await file.arrayBuffer())
  check(bytes.length===version.bytes&&await sha(bytes)===version.pdf)
  const parts=[]
  let cursor=0
  for(const [start,,length] of ranges){
    parts.push(bytes.subarray(cursor,start))
    cursor=start+length
  }
  parts.push(bytes.subarray(cursor))
  const diff=new Uint8Array(await new Blob(parts).arrayBuffer())
  await rebuild(packet,diff,version,ranges)
  return diff
}

export async function revisedIntro(packet,diff){
  return rebuild(packet,diff,intro,spans)
}
export async function revisedTraining(packet,diff){
  return rebuild(packet,diff,training,trainingSpans)
}
async function rebuild(packet,diff,version,ranges){
  const context=version===training?['ascend.training.v1',intro.source]:['ascend.intro.v1',replacement.source]
  check(packet.source===replacement.source&&packet.draft.resume.sha256===replacement.pdf&&
    await sha(packet.bytes)===replacement.pdf&&
    await sha(JSON.stringify([...context,version.pdf,version.bytes]))===version.source)
  const bytes=new Uint8Array(version.bytes)
  let cursor=0,used=0
  for(const [start,offset,length] of ranges){
    bytes.set(diff.subarray(used,used+start-cursor),cursor)
    used+=start-cursor
    bytes.set(packet.bytes.subarray(offset,offset+length),start)
    cursor=start+length
  }
  check(diff.length===used+bytes.length-cursor)
  bytes.set(diff.subarray(used),cursor)
  check(await sha(bytes)===version.pdf)
  const resume={...packet.draft.resume,bytes:bytes.length,sha256:version.pdf}
  return {...packet,draft:{...packet.draft,resume},bytes,source:version.source}
}
