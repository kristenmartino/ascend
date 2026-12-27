// The isolated practice page accepts one pointer on a current image. No typing,
// URL, account identifier, job selection, file, invitation or application data.
export const width=960,height=600
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
const shape=(v,s)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join()===s
export function command(v){
  if(v?.mode==='click')return shape(v,'frame,mode,x,y')&&hex(v.frame)&&
    Number.isInteger(v.x)&&v.x>=0&&v.x<width&&Number.isInteger(v.y)&&v.y>=0&&v.y<height
  return shape(v,'mode')&&['open','read','close'].includes(v.mode)
}
export function validPractice(v,mode){
  if(v?.state==='prompt')return ['open','read','click'].includes(mode)&&v.width===width&&v.height===height&&shape(v,'frame,height,image,state,width')&&hex(v.frame)&&
    typeof v.image==='string'&&v.image.length<=300000&&v.image.length%4===0&&
    /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(v.image)
  if(!shape(v,'state'))return false
  if(v.state==='unavailable')return true
  if(mode==='close')return ['closed','inactive'].includes(v.state)
  if(mode==='click')return ['complete','inactive','starting'].includes(v.state)
  return ['inactive','starting','complete','closed'].includes(v.state)
}
