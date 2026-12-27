// Local preview only. Objections and unapproved passages stay out of the
// application version, the batch log and any hosted request.
type Flag={sentence:string,reason:string}
export default function WritingReview({summaryIssue,letterIssue}:{summaryIssue?:Flag,letterIssue?:Flag}){
  return <>{[summaryIssue,letterIssue].map((flag,i)=>flag&&<details key={i}>
    <summary>{i?'Letter':'Résumé'} · Check the disputed sentence</summary>
    <p>Withheld from the draft</p>
    <blockquote>{flag.sentence}</blockquote>
    <p>Reviewer’s concern · {flag.reason}</p>
    <small>Check this against the selected evidence. A reviewer can misread a proposal or limitation.</small>
  </details>)}</>
}
