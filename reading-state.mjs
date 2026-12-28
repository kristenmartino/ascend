// Commands describe the server's sealed copy or anonymous live page. No caller-supplied links,
// selectors, coordinates, text, credentials or application answers.
const modes=Object.freeze({'viewer-check':'check','viewer-open':'open','viewer-renew':'renew','viewer-close':'close',
  'view-open':'open','view-read':'read','view-close':'close','view-scroll':'scroll',
  'live-open':'open','live-read':'read','live-close':'close','live-scroll':'scroll'})
export const viewMode=action=>typeof action==='string'&&Object.hasOwn(modes,action)?modes[action]:null
export const frameKey=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)
const shape=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join()===keys
export function viewCommand(body){
  if(!viewMode(body?.action))return false
  if(viewMode(body.action)==='scroll')return shape(body,'action,direction,frame')&&
    frameKey(body.frame)&&['up','down'].includes(body.direction)
  return shape(body,'action')
}
export function viewReply(value,mode,previous,live=false){
  if(!['open','read','scroll','close'].includes(mode))return false
  if(value?.state==='ready')return mode!=='close'&&shape(value,'atBottom,atTop,frame,height,image,state,width')&&
    value.width===960&&value.height===600&&typeof value.atBottom==='boolean'&&typeof value.atTop==='boolean'&&
    frameKey(value.frame)&&(mode!=='scroll'||value.frame!==previous)&&
    typeof value.image==='string'&&value.image.length<=300000&&value.image.length%4===0&&
    /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value.image)
  return shape(value,'state')&&(['inactive','unavailable','closed'].includes(value.state)||
    mode!=='close'&&(['changed','verification'].includes(value.state)||live&&['human','email','login'].includes(value.state)))
}
