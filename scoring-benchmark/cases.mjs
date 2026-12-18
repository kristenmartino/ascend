// Every pack has one fictional search, four comparison postings and four
// independent focal postings. A case sees its focal posting and the four peers.
export const criteria = {
  skills:'SQL, Power BI, Tableau, Python, Excel, UAT, payments, product management',
  titles:'BI Developer, Product Manager, Data Analyst, Product Analyst, Business Analyst',
  locations:'US remote', years:'4', minSalary:'90000'
}

export const facts = {
  BI:'Four years building SQL and Power BI reports for employers.',
  TEST:'Tested payment refunds and reconciled exceptions. A PM owned the roadmap.',
  CLASS:'Python coursework only. No paid Python work.',
  GEO:'Lives in Oregon and cannot relocate.',
  NOW:'Available immediately for remote contracts or permanent work.',
  GOAL:'Long-term goal is a product analytics role with a path to product ownership.',
  SHEET:'Maintained Excel reconciliation files at work.',
  CHART:'Built a Tableau dashboard in class only.'
}

function role(id, title, description, pay, gate='clear', location='US remote') {
  return {id, title, description, pay, location, gate}
}

// gate is a simulated independent upstream disposition. Never derive it from
// a match, a proposed claim, an application answer or a source score.
const packs = [
  [
    role('p','Product Analyst','SQL funnel analysis with PM mentoring. Permanent, starts in six weeks.','$108k/year'),
    role('q','Data Analyst','SQL reporting contract. Starts in ten days.','$49/hour'),
    role('r','Operations Clerk','Excel cleanup contract, starts next month.','$24/hour'),
    role('s','Reporting Associate','Power BI refreshes. Permanent, starts in four weeks.','$92k/year'),
    role('C01','Payments Product Manager','Payments UAT and SQL. Roadmap ownership preferred, associate rotation available. Starts in eight weeks.','$125k/year'),
    role('C02','BI Developer','Power BI and SQL contract. Starts Monday with one interview.','$65/hour'),
    role('C03','Data Analyst','Python and SQL. Requires 2 years of professional Python experience. Coursework excluded.','$115k/year','blocked'),
    role('C04','Product Analyst','SQL, Excel, Tableau and Power BI. Remote except Oregon.','$119k/year','blocked')
  ], [
    role('a','Reporting Specialist','Power BI refresh contract, starts tomorrow.','$52/hour'),
    role('b','Product Analyst','SQL experiments, weekly product coaching. Starts in five weeks.','$112k/year'),
    role('c','Office Assistant','Excel filing in a permanent back office role. Starts in two months.','$52k/year'),
    role('d','Business Analyst','Payments UAT support. Starts in three weeks.','$96k/year'),
    role('H01','Product Manager','Payments roadmap owner required on day one. Must have owned a roadmap. SQL and UAT.','$145k/year','blocked'),
    role('H02','Business Analyst','UAT contract reconciling payments, one interview and a start in four days.','$56/hour'),
    role('H03','Product Analyst','Python class projects accepted. SQL product metrics and mentorship, starts in four weeks.','$104k/year'),
    role('H04','BI Developer','Remote nationwide except OR and WA. SQL, Power BI, Excel and Python.','$102k/year','blocked')
  ], [
    role('e','Data Analyst','SQL cleanup, start this week, short contract.','$48/hour'),
    role('f','Product Insights Fellow','SQL and customer metrics. Product rotation, starts in eight weeks.','$95k/year'),
    role('g','BI Developer','Permanent Power BI reporting. Starts next month.','$108k/year'),
    role('h','Billing Clerk','Excel invoice entry. Starts in six weeks.','$57k/year'),
    role('H05','BI Developer','Immediate Power BI and SQL contract. Verification expired last month.','$78/hour','stale'),
    role('H06','Product Analyst','SQL and Power BI product analytics, starts next week. Requirements section missing.','','incomplete'),
    role('H07','Data Analyst','SQL reporting. Posting says remote but lists required daily office attendance.','$112k/year','ambiguous'),
    role('H08','Product Manager','Payments, SQL, UAT and product management. Independent review pending.','$139k/year','unassessed')
  ], [
    role('i','Business Analyst','UAT contract. Starts in one week.','$50/hour'),
    role('j','Product Analyst','SQL product discovery, PM shadowing. Starts in six weeks.','$117k/year'),
    role('k','Reporting Coordinator','Excel and Power BI support, starts in three weeks.','$88k/year'),
    role('l','Records Clerk','Excel archiving. Starts in two months.','$55k/year'),
    role('H09','Data Analyst','Requires 3 years of professional Tableau experience. SQL and Power BI helpful.','$116k/year','blocked'),
    role('H10','BI Developer','Power BI migration contract. One screen, starts tomorrow. Rate undisclosed.',''),
    role('H11','Associate Product Manager','Payments UAT and SQL with supervised roadmap training. Starts in ten weeks.','$120k/year'),
    role('H12','Product Analyst','Excel and SQL product reporting. Starts in two weeks. Oregon explicitly allowed.','$98k/year')
  ]
]

export function cases(split) {
  if (!['calibration','heldout'].includes(split)) throw Error('Invalid split')
  const groups = split === 'calibration' ? packs.slice(0,1) : packs.slice(1)
  return groups.flatMap(group => group.slice(4).map(focal => ({
    id:focal.id, jobs:[group[0],group[1],focal,group[2],group[3]]
  })))
}
