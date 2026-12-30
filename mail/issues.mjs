// Public error vocabulary. Provider text, account IDs and query strings are never logged.
const steps=new Set(['account','history','workspace','archive','storage','reader','cache','renewal','profile',
  'matching','first_page','next_page','folder','save'])
const reasons=new Set(['sign_in_required','identity','permission','throttled','pagination','narrow_window',
  'scope','query','mail_unavailable','history_full','window'])
export function diagnostics(){
  let stage='session',canonical=false
  return {
    trace(value){
      if(steps.has(value))stage=value
      if(value==='canonical_page')canonical=true
    },
    result(error){
      const reason=error&&reasons.has(error.message)?error.message:stage
      const issue=stage==='session'||stage==='account'?'session':
        ['sign_in_required','permission','scope'].includes(reason)?'consent':
        ['history','workspace','archive'].includes(stage)?'history':
        ['storage','save'].includes(stage)?'storage':
        reason==='narrow_window'?'volume':
        ['cache','reader','renewal','profile'].includes(stage)?'renewal':'inbox'
      return {issue,summary:error?stage+' '+reason:canonical?'complete canonical_page':'complete'}
    }
  }
}
export const advice={
  session:'Your Ascend session needs to be refreshed. Sign in to Ascend again.',
  history:'Ascend could not load your application history. Refresh the workspace and check email again.',
  storage:'Ascend could not access the private email records. Try Check email again shortly.',
  consent:'Microsoft requires new authorization. Connect Outlook and grant read-only access.',
  volume:'There were too many messages to check in one scan. Review the original inbox.',
  renewal:'Ascend could not refresh Microsoft access. Try Check email again before reconnecting.',
  inbox:'Ascend could not finish reading the Inbox. Try Check email again shortly.'
}
