import styles from './CompletionView.module.css'

export type Step={number:number,label:string,image?:string}

export default function CompletionView({step}:{step:Step}){
  return <section className={styles.card} aria-label="Application progress">
    <div className={styles.header}><strong>Ascend browser</strong><span>Step {step.number} of 5</span></div>
    <progress value={step.number} max="5" aria-label="Form completion"/>
    <p role="status">{step.label}</p>
    {step.image&&<details>
      <summary>View the form in progress</summary>
      <img alt="Greenhouse form from this attempt" src={'data:image/jpeg;base64,'+step.image}/>
    </details>}
    <small>Keep this review open. If verification is required, Ascend will stop. A completed form still needs an employer receipt.</small>
  </section>
}
