import styles from './CompletionView.module.css'

export type Step={number:number,label:string,image?:string,viewer?:{src:string,loaded:(el:HTMLIFrameElement)=>void,close:()=>void}}

export default function CompletionView({step}:{step:Step}){
  return <section className={styles.card} aria-label="Application progress">
    <div className={styles.header}><strong>Ascend browser</strong><span>Step {step.number} of 5</span></div>
    <progress value={step.number} max="5" aria-label="Form completion"/>
    <p role="status">{step.label}</p>
    {step.image&&<details>
      <summary>View the form in progress</summary>
      <img alt="Greenhouse form from this attempt" src={'data:image/jpeg;base64,'+step.image}/>
    </details>}
    {step.viewer?<div>
      <p>Stay on this tab. If Greenhouse displays a visual check, complete it yourself in this window. Ascend will continue on the same page. Sign-in and email codes are unsupported.</p>
      <iframe className={styles.browser} title="Original application browser" src={step.viewer.src} referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin" allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; display-capture 'none'"
        onLoad={event=>step.viewer?.loaded(event.currentTarget)} onError={step.viewer.close}/>
      <small>Closing this view stops monitoring. It cannot undo an upload or application. Check the original record before taking further action.</small>
    </div>:<small>Keep this review open. A completed form still needs an employer receipt.</small>}
  </section>
}
