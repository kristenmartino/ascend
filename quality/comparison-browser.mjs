// Synthetic package used only by the intercepted browser fixture.
const row=(text,...ids)=>({text,ids})
const result={strategy:{need:'Weekly reporting.',caseForInterview:'Reconcile returns and sales.',gap:'No external rollout evidence.',researchEffect:'Posting only.'},
 ids:['accuracy','report','launch','mapping','returns','planning'],skills:['sql','bi','delivery'],
 summary:[row('Investigated sales reporting discrepancies using SQL.','accuracy'),row('Built Power BI reports for managers.','report')],
 letter:[row('I would start with a returned order at Sample Markets.'),row('At Example Retail I checked for duplicate returns.','accuracy'),row('I would ask a store manager which week should reflect that change.')],
 answers:[row('I used SQL to compare warehouse records and sales reports.','accuracy')]}
const approve=({part,records})=>({part,quotes:Object.fromEntries(records.map(r=>[r.id,r.text])),supported:true,relevant:true,reason:'Supported by the record.'})
import {hostedStrategy} from './hosted-strategy.mjs'
import {createRouter} from '../routing/models.mjs'
import {prepare,project} from '../routing/packet.mjs'
import {readUsage} from '../routing/service.mjs'
export function respond(persona,input){
 if(persona==='critic')return 'Keep the concrete reporting example.'
 if(persona==='audit')return JSON.stringify({rows:input.units.map(approve)})
 return JSON.stringify({...result,heading:'Sales reporting',answers:[]})
}
