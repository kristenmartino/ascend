// The only failure information allowed across the browser boundary.
// Never interpolate site text, exceptions, identifiers or credential values.
const explanations={
 clock:'A date in this draft no longer matches the employer’s calendar. Review the date before continuing.',
 assessment:'This step needs you. Check the assessment instructions in your employer account.',
 setup:'The private browser could not start. Check browser availability.',
 login:'Ascend could not verify a signed-in employer session. Check your employer account.',
 challenge:'The employer requires a verification step. Check the account directly.',
 restricted:'The employer restricted access. Wait for the restriction to clear.',
 history_identity:'Ascend could not verify the account on the application history page. Check the signed-in email.',
 history_load:'The employer application history did not load. Check Candidate Home.',
 history_incomplete:'The employer history was incomplete. Check all pages and tabs.',
 history_prior:'The employer shows a prior application for this role. Check its status before taking any action.',
 history_unclear:'Ascend could not distinguish a saved draft from a prior application. Check the employer’s application history.',
 history_changed:'The posting and application history did not agree. Check whether this draft can still be resumed.',
 posting:'Ascend could not verify the posting and account together. Check that the job is still open.',
 session:'The private session expired or changed. Check the employer record.',
 form:'The current form did not match the reviewed fields. Compare the saved draft with the employer form.',
 field:'Ascend could not verify a field value. Check the employer draft for missing or changed answers.',
 document:'Ascend could not verify the résumé or attachment. Check the files in the employer draft.',
 review:'The employer review did not match the approved application. Compare the answers and attached file.',
 navigation:'Ascend could not verify a unique next control. Check the current employer page.',
 planner:'The visual check could not confirm the next action. Check the employer draft.',
 save:'The employer did not confirm a form save. Check the last saved page.',
 approval:'The one-time approval check failed. Check the draft and prior attempts.',
 connection:'The private browser connection ended unexpectedly. Check the employer record.',
 receipt:'Ascend could not verify a matching receipt. Check the employer account and inbox. Do not resubmit.'
}
export function explanation(code){
 return typeof code==='string'&&Object.hasOwn(explanations,code)?explanations[code]:undefined
}
export function stopCode(code,fallback='connection'){
 return explanation(code)?code:explanation(fallback)?fallback:'connection'
}
export function workerStop(stage,reason){
 if(stage.startsWith('throttled:')||reason==='restricted')return 'restricted'
 if(['challenge','history_challenge','verification'].includes(reason)||stage==='challenge')return 'challenge'
 if(reason==='clock')return 'clock'
 if(reason==='expired')return 'session'
 if(stage==='setup')return 'setup'
 if(stage==='history')return stopCode(reason,'history_load')
 if(stage==='posting')return 'posting'
 if(stage!=='draft')return 'login'
 if(['file','document'].includes(reason))return 'document'
 if(['action','button','size','moving','repeat','step'].includes(reason))return 'navigation'
 if(['invalid','readback','changed','field'].includes(reason))return 'field'
 if(['identity','session'].includes(reason))return 'session'
 if(reason==='plan')return 'planner'
 return stopCode(reason,'form')
}
