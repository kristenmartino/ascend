export const promptKey=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x)
export function validWindow(value){
  if(!value||typeof value!=='object')return false
  if(value.stage==='prompt')return promptKey(value.promptId)&&Object.keys(value).sort().join()==='promptId,stage'
  return ['monitoring','focused','waiting'].includes(value.stage)&&Object.keys(value).join()==='stage'
}
export const focusAction=x=>typeof x==='string'&&x.startsWith('focus:')&&promptKey(x.slice(6))
