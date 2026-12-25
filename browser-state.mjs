// Labels only. Never let data from the host become a link, prompt or receipt.
export const browserModes=Object.freeze({'browser-open':'open','browser-read':'read','browser-close':'close'})
export function browserAction(value){
  return typeof value==='string'&&Object.hasOwn(browserModes,value)
}
export function browserResult(action,state){
  if(!browserAction(action))return false
  if(state==='unavailable')return true
  if(action==='browser-close')return state==='closed'||state==='inactive'
  return ['ready','changed','verification','inactive','closed'].includes(state)
}
