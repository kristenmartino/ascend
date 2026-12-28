// One approved run on one original form. This object has no authority to
// start a run, authorize a write, answer verification or infer a receipt.
import {visibleStep} from './visible-step.mjs'

const refused=()=>{throw Error('Application stopped')}
export async function automaticForm(page,url,guard,live,retained){
  if(typeof guard.beforeFill!=='function'||!live()||page.url()!==url)refused()
  const original=await page.evaluateHandle(()=>{
    const forms=document.querySelectorAll('form#application-form')
    if(forms.length!==1)throw Error('Application changed')
    return {doc:document,form:forms[0]}
  })
  let stage='blank',busy=false,stopped=false
  const available=()=>!stopped&&live()&&!page.isClosed()&&page.url()===url
  const same=async()=>available()&&(!retained||await retained.evaluate(([doc,form])=>
    document===doc&&form?.isConnected===true&&form===doc.querySelector('form#application-form')))&&
    await original.evaluate(({doc,form})=>
    doc===document&&form.isConnected&&form===document.querySelector('form#application-form')&&
    document.querySelectorAll('form#application-form').length===1)&&available()
  async function check(){
    try{
      if(!await same()||await page.evaluate(visibleStep)!=='monitoring'||!await same())refused()
      return true
    }catch{stopped=true;refused()}
  }
  async function step(from,to,work){
    if(stopped||busy||stage!==from){stopped=true;refused()}
    busy=true
    try{
      await check()
      if(await work()!==true)refused()
      await check()
      stage=to
    }catch{stopped=true;refused()}
    finally{busy=false}
  }
  return {
    check,
    start:()=>step('blank','answers',async()=>await guard.beforeFill()),
    // Enter and read back all four contact fields before the first file
    // change event. A file change alone can initiate the upload.
    contact:(inspect,view,values,unchanged)=>step('answers','contact',async()=>{
      if(!await unchanged())return false
      await check()
      if(!(await page.evaluate(inspect,view,values,'contactOnly'))?.checked)return false
      await check()
      return (await page.evaluate(inspect,view,values,'readContact'))?.checked===true&&await unchanged()
    }),
    async attach(inspect,view,values,unchanged){
      await step('contact','attaching',unchanged)
      await check()
      const result=await page.evaluate(inspect,view,values,'attachOnly')
      if(!available()||result?.reason||result?.letter!==false){stopped=true;refused()}
      return result
    },
    async dispose(){
      stopped=true
      await original.dispose().catch(()=>{})
    }
  }
}
