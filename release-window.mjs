// A public layout fingerprint is only a display filter. Authority is a
// single database claim on the original applicant's witnessed revision.
export const boardKey='2083e993c41d3514fa81232364dfffd96f8498d41911095411cf068645ba0a88'
export const formKey='bfe48e2deaf933dc9fcca0bbe04ba35317efba09c216520458d3d3d53d85c606'
// The journal for the seventh result was projected at revision 83. This
// lower bound only rules out older snapshots. The server and journal must
// independently match the live revision, exact review and entire history.
export const afterSeven=rev=>Number.isSafeInteger(rev)&&rev>=83&&rev<=2147483645
export function matchingReview(input){
  return input?.version===2&&input.intent==='apply-now'&&input.approval==='approve-and-apply'&&
    input.screen?.digest===formKey&&input.screen.letter===false&&
    Array.isArray(input.screen.answers)&&input.screen.answers.length===6
}
export async function matchingBoard(url){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url))
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')===boardKey
}
