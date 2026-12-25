// Explicit commands only. A blank session cannot restore an application.
import s from './Workspace.module.css'
const statusText={
  ready:'The blank page was open at the last check. No answers or documents were sent.',
  inactive:'No blank session was found for this review.',
  changed:'The browser stopped because the public page changed. Keep the application on hold.',
  unavailable:'Browser status unavailable. Check again before starting another session.',
  verification:'The page requested verification. Ascend stopped the check.',
  closed:'The blank browser is closed.'
}
export default function BlankSession({state,busy,request}:any){
  const disabled=!!busy||!!state.loading
  const click=(action:string)=>(event:any)=>{
    if(!disabled&&event.isTrusted)void request(action)
  }
  return <details>
    <summary>Private blank browser</summary>
    <p>Keep a blank copy of the public form open on the server for up to 15 minutes.
      This uses metered browser time. It cannot reopen an application, answer a prompt or submit anything.</p>
    <div>
      <button type="button" className={s.btn} disabled={disabled||state.browser==='ready'}
        onClick={click('browser-open')}>Start blank browser</button>{' '}
      <button type="button" className={s.btn} disabled={disabled}
        onClick={click('browser-read')}>Check browser status</button>{' '}
      <button type="button" className={s.btn} disabled={disabled}
        onClick={click('browser-close')}>Close blank browser</button>
    </div>
    <p role="status">{state.loading==='browser'?'Checking the private browser…':
      statusText[state.browser as keyof typeof statusText]}</p>
  </details>
}
