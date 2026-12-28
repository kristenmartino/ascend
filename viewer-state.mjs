// Only the server can choose the temporary endpoint. No caller URLs, inputs or job data.
export const viewerParent='https://ascend.kristenmartino.ai'
export const viewerOrigin=value=>typeof value==='string'&&/^https:\/\/sb-[a-z0-9-]{1,59}[a-z0-9]\.vercel\.run$/.test(value)
const exact=(object,names)=>object&&typeof object==='object'&&!Array.isArray(object)&&
  Object.keys(object).sort().join()===names
export function viewerReply(value,mode){
  if(mode==='check')return value?.state==='held'?exact(value,'origin,state')&&viewerOrigin(value.origin):
    value?.state==='unavailable'&&exact(value,'state')
  if(!['open','renew','close'].includes(mode))return false
  if(value?.state==='ready')return mode!=='close'&&exact(value,'origin,state,ticket')&&
    viewerOrigin(value.origin)&&typeof value.ticket==='string'&&/^[a-f0-9]{64}$/.test(value.ticket)
  return exact(value,'state')&&(['unavailable','inactive','closed'].includes(value.state)||
    mode!=='close'&&['changed','verification','human','login','email'].includes(value.state))
}
export function viewerMessage(event,child,origin){
  if(!child||event.source!==child||event.origin!==origin||!viewerOrigin(origin)||!exact(event.data,'type'))return null
  if(event.data.type==='ascend-viewer-stopped')return 'stopped'
  return event.data.type==='ascend-viewer-active'?'active':null
}
