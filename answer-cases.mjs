// Each row supplies a question, two fictional facts and two literal anchors.
// Anchors test coverage only. Never pass them to a model.
const topics={
  'Analytics engineering':'warehouse lineage and invoice reporting',
  'Business intelligence':'clinic reporting and missed appointments',
  'Product management':'product discovery and customer onboarding',
  'Applied AI':'retrieval quality for research teams',
  'Revenue operations':'revenue controls and billing systems',
  'Software engineering':'developer tools and integration tests'
}
const roles={
  'Analytics engineering':[
    ['Describe a warehouse migration and how you checked the warehouse totals.','Mapped warehouse tables to the new schema.','Reconciled warehouse totals by region.','new schema','by region'],
    ['How do you test dbt models for duplicates and missing references?','Tested dbt models for duplicate keys.','Checked dbt references against parent records.','duplicate keys','parent records'],
    ['Describe a late data incident and the data recovery.','Traced late data to a delayed export.','Replayed the data load from a checkpoint.','delayed export','checkpoint'],
    ['How do you review dataset freshness and volume?','Compared dataset timestamps to the refresh schedule.','Checked dataset volume against weekday averages.','refresh schedule','weekday averages'],
    ['Why are you interested in this role?','Built warehouse models for invoice reporting.','Documented warehouse lineage for analysts.','invoice reporting','lineage']
  ],
  'Business intelligence':[
    ['Describe a Power BI dashboard and who used the dashboard.','Built a Power BI dashboard for store managers.','Added dashboard filters for regional sales.','store managers','regional sales'],
    ['How do you confirm KPI definitions and validate KPI results?','Reviewed KPI definitions with finance.','Compared KPI results with ledger totals.','finance','ledger totals'],
    ['Describe a reporting discrepancy and how you resolved the reporting issue.','Found duplicate reporting periods in a calendar table.','Rebuilt the reporting calendar with unique dates.','duplicate reporting periods','unique dates'],
    ['How do you investigate slow dashboards and test dashboards after changes?','Traced slow dashboards to repeated queries.','Tested dashboards with representative filters.','repeated queries','representative filters'],
    ['What interests you about this role?','Created reporting templates for clinic managers.','Documented reporting rules for missed appointments.','clinic managers','missed appointments']
  ],
  'Product management':[
    ['Describe a roadmap tradeoff and how you communicated the roadmap decision.','Compared roadmap options using renewal risk.','Shared the roadmap decision with account teams.','renewal risk','account teams'],
    ['How do you conduct discovery and prioritize discovery findings?','Reviewed discovery interviews for recurring problems.','Compared discovery findings against support volume.','recurring problems','support volume'],
    ['Tell me about a launch you supported and a launch risk you raised.','Supported a launch by coordinating user testing.','Flagged a launch risk involving delayed translations.','user testing','delayed translations'],
    ['How do you evaluate feature adoption and collect feature feedback?','Checked feature adoption by customer segment.','Reviewed feature feedback from support tickets.','customer segment','support tickets'],
    ['Why are you interested in this role?','Tested product prototypes with new customers.','Translated product feedback into onboarding improvements.','new customers','onboarding improvements']
  ],
  'Applied AI':[
    ['Describe a retrieval problem and how you measured retrieval quality.','Found irrelevant retrieval matches in long documents.','Measured retrieval recall on labeled questions.','long documents','labeled questions'],
    ['How do you test AI answers for accuracy and unsupported claims?','Compared AI answers with cited passages.','Checked unsupported claims against a reference set.','cited passages','reference set'],
    ['Describe a model evaluation and how you handled model disagreements.','Built a model evaluation rubric for factual accuracy.','Escalated model disagreements for independent review.','factual accuracy','independent review'],
    ['How do you monitor model drift and investigate model alerts?','Compared model inputs with a reference window.','Reviewed model alerts by customer segment.','reference window','customer segment'],
    ['Why are you interested in this role?','Built retrieval workflows for research teams.','Created retrieval tests for conflicting sources.','research teams','conflicting sources']
  ],
  'Revenue operations':[
    ['Describe a billing audit and what you found in the billing records.','Reconciled billing records against signed orders.','Identified missing billing lines for renewals.','signed orders','renewals'],
    ['How do you validate revenue forecasts and review revenue variance?','Compared revenue forecasts with booked contracts.','Reviewed revenue variance by renewal month.','booked contracts','renewal month'],
    ['Describe a pricing experiment and the pricing decision it informed.','Compared pricing options on matched routes.','Recommended a pricing pilot for off-peak travel.','matched routes','off-peak travel'],
    ['How do you check invoice completeness and identify invoice errors?','Checked invoice counts against active subscriptions.','Reviewed invoice exceptions for duplicate charges.','active subscriptions','duplicate charges'],
    ['What interests you about this role?','Mapped revenue flows across billing systems.','Developed revenue controls for contract amendments.','billing systems','contract amendments']
  ],
  'Software engineering':[
    ['Describe an API incident and how you restored API service.','Traced API failures to exhausted connections.','Restored API service by recycling the connection pool.','exhausted connections','connection pool'],
    ['How do you test retries and prevent duplicate requests?','Tested retries with simulated timeouts.','Verified duplicate requests used the same idempotency key.','simulated timeouts','idempotency key'],
    ['Describe a release problem and your release rollback.','Detected a release regression in the search index.','Restored the previous release using a feature flag.','search index','feature flag'],
    ['How do you review pull requests and check test coverage?','Reviewed pull requests for boundary conditions.','Checked test coverage for failure paths.','boundary conditions','failure paths'],
    ['Why are you interested in this role?','Built developer tools for local testing.','Maintained developer documentation for integration tests.','local testing','integration tests']
  ]
}
export const cases=Object.entries(roles).flatMap(([role,rows])=>rows.map(([question,a,b,x,y])=>{
  const first=(s)=>'I '+s[0].toLowerCase()+s.slice(1)
  const motivation=/interested|interests/.test(question)
  const topic=topics[role]
  return {role,question:motivation?question.replace('this role','this role focused on '+topic):question,
    bullets:[a,b],description:'The team works on '+topic+'.',
    draft:[(motivation?'This role interests me because ':'')+first(a),first(b)],parts:[new RegExp(x,'i'),new RegExp(y,'i')]}
}))
