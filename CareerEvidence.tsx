import {useHosted} from './routing/ModelContext'
export default function CareerEvidence({career,hosted}:any){
  const {automatic}=useHosted()
  if(!career)return null
  return <details>
    <summary>Career evidence · {career.examples.length} examples · {career.family}</summary>
    <p>{hosted?(automatic?'Asking sends matched evidence to the hosted model and may incur a charge.':'Check the exact evidence in the hosted request before sending.'):'Review runs on this device.'} A refreshed posting can change these matches.</p>
    <small>{career.skills.join(' · ')}<br/>{career.education.join(' · ')}</small>
    {career.style.map(x=><p key={x}>{x}</p>)}
    {career.examples.map(x=><p key={x.id}><b>{x.employer} · {x.source}</b><br/>{x.text}<br/><small>{x.limits.join(' · ')}</small></p>)}
  </details>
}
