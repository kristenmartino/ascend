// Fictional fixtures only. This route has no workspace access, file input or save action.
export const sampleProfile={
 name:'Alex Taylor',contact:'ALEX TAYLOR\nalex@example.com',version:'sample',date:'Sample profile',
 education:['B.S., Information Systems'],
 roles:[
  {id:'bi',name:'BI Developer',keywords:['reporting','power bi','bi'],targets:['Reporting Analyst'],lead:['report','accuracy'],support:['mapping'],skills:['sql','bi'],theme:'Reporting analyst who builds Power BI dashboards and reconciles sales figures against warehouse data.'},
  {id:'delivery',name:'Implementation Consultant',keywords:['implementation','onboarding'],targets:['Implementation Consultant'],lead:['launch','mapping'],support:['accuracy'],skills:['delivery','sql'],theme:'Implementation specialist who coordinates onboarding, maps data across systems and validates launches with customer teams.'}
 ],
 jobs:[{id:'retail',name:'Example Retail',title:'Reporting Analyst',start:'2023-05',end:null},{id:'logistics',name:'Example Logistics',title:'Implementation Analyst',start:'2020-09',end:'2023-04'}],
 items:[
  {id:'report',job:'retail',variant:'report-v1',text:'Built Power BI reports for store managers to compare sales with weekly targets and investigate returns.',topics:['reporting','dashboards'],limits:['Internal reporting only']},
  {id:'accuracy',job:'retail',variant:'accuracy-v1',text:'Used SQL to trace discrepancies between warehouse records and sales reports, then added checks for duplicate returns.',topics:['validation'],limits:[]},
  {id:'launch',job:'logistics',variant:'launch-v1',text:'Coordinated customer onboarding and tested order imports with branch managers before launch.',topics:['implementation'],limits:['No people management']},
  {id:'mapping',job:'logistics',variant:'mapping-v1',text:'Mapped order fields between two systems and documented exceptions for customer support.',topics:['integration'],limits:[]}
 ],
 skills:[{id:'sql',label:'SQL',links:['accuracy']},{id:'bi',label:'Power BI',links:['report']},{id:'delivery',label:'Customer onboarding',links:['launch']}]
}
export const sampleJobs=[
 {company:'Sample Markets',title:'BI Developer',descriptionKind:'full',description:'Build Power BI dashboards for store leadership. Reconcile returns with SQL, explain discrepancies and document key sales metrics. Partner with store managers to validate weekly reports and investigate duplicate returns.'},
 {company:'Sample Transit',title:'Implementation Consultant',description:'Lead customer onboarding. Map order fields, test imports with users, and coordinate launch decisions across branches.'}
]
