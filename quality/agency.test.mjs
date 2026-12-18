import test from 'node:test'
import assert from 'node:assert/strict'
import {equivalentAgency} from './agency.mjs'

function prove(text,limits,claim,...changes){
  const e={text,limits}
  assert.equal(equivalentAgency(e,claim),true,claim)
  for(const [from,to] of changes){
    const edited=claim.replace(from,to)
    assert.notEqual(edited,claim)
    assert.equal(equivalentAgency(e,edited),false,edited)
  }
  assert.equal(equivalentAgency(e,claim+' I managed that group.'),false)
  assert.equal(equivalentAgency({...e,text:text+' I only observed.'},claim),false)
  assert.equal(equivalentAgency({...e,limits:[...limits,'Permission was later revoked.']},claim),false)
  for(const limit of limits)assert.equal(equivalentAgency({...e,limits:limits.filter(l=>l!==limit)},claim),false)
}

test('separate a recurring responsibility, preparation and documentation from control of the decision',()=>{
  prove('I owned the monthly inspection calendar and helped the director plan the safety inspection.',
    ['The director alone owned the safety inspection plan.', 'I did not own that plan.'],
    'I owned the monthly calendar, but I only assisted with the safety inspection plan.',
    ['only assisted with','owned'],['monthly','annual'])
  prove('I collected agenda items for the monthly budget meeting and sent the agenda to the managers. The treasurer chaired the meeting.',
    ['I supported meeting preparation only.','I did not chair or co-chair the meeting.'],
    'I gathered topics and circulated the monthly agenda to the managers for a meeting chaired by the treasurer.',
    ['treasurer','managers'],['chaired by the treasurer','I chaired'])
  prove('I served as the recording clerk for a school board. I recorded a unanimous vote to approve a resolution and did not vote myself.',
    ['My role was nonvoting.','The voting members unanimously approved the resolution.'],
    "As a nonvoting clerk, I documented the school board's unanimous approval of the resolution.",
    ['nonvoting','voting'],['approval','rejection'])
})

test('assistance retains the qualifier, the individual responsible, and the scope',()=>{
  prove('I checked proposed interview assignments for repeat candidates before each of six sessions.',
    ['I flagged possible repeats.','Only the coordinator could change the assignments.','I made no changes to the assignments.'],
    'I flagged possible repeat candidates before sessions began, leaving changes to the coordinator.',
    ['coordinator','director'],['possible ',''],['before','after'])
  prove('I scheduled visiting artists for a summer festival and facilitated three workshops while the coordinator was away.',
    ['I had no standing facilitator appointment.','My facilitation was restricted to those three workshops.'],
    'I scheduled artists and filled in as facilitator three times without holding a permanent facilitator role.',
    ['three','four'],['without','while'])
  prove('I helped a planning team plot proposed access points on a scale model during a training workshop.',
    ['The exercise was confined to the model.','I did not plot any points on the physical building.'],
    'During training I assisted the planning team with plotting proposed access points on a model of the building.',
    ['a model of the building','the building'],['assisted','led'])
  prove('I compiled the afternoon sales totals for five retail stores. My manager compiled the evening totals for those same stores.',
    ['I covered afternoons exclusively.','Both of us contributed to the daily report.'],
    'My contribution to the daily retail report covered afternoon sales totals on all five stores. A manager supplied the evening figures.',
    ['afternoon sales','evening sales'],['five','six'],['manager','partner'])
})

test('approval, refusal and signoff bind to the precise person, object and order of actions',()=>{
  prove('I submitted a preliminary budget to the admissions panel after the chair signed off on the enrollment list.',
    ['The chair approved only the enrollment list.','The panel received the budget but had not approved it when my assignment ended.'],
    'Once the chair approved the enrollment list, I sent the preliminary budget to the panel for review.',
    ['chair','panel'],['enrollment list','budget'],['Once','Before'])
  prove('I translated the approved safety checklist into Italian. The safety team had approved the German original before I began.',
    ['The team did not review my Italian translation.','Approval was confined to the German text.'],
    'I prepared an Italian translation of the safety checklist after the safety team approved the German version.',
    ['German','Italian'],['after','before'])
  prove('I assembled the weekly mileage claims and asked the finance director to approve them. The director declined the request because three logs were missing.',
    ['The director made the refusal.','I did not have authority to approve or reject claims.'],
    'The finance director withheld approval for the weekly mileage claims I compiled because three logs were missing.',
    ['The finance director','I'],['three','two'],['withheld','granted'])
})

test('mixed decisions preserve each disposition and quantity separately',()=>{
  prove('I prepared a security proposal for the north loading dock and the south loading dock. The managers approved changes in the north dock and rejected them in the south dock.',
    ['The proposal covered both docks.','Approval was granted for one dock only.'],
    'Of the two loading docks in my security proposal, the managers approved changes only in the north and declined them in the south.',
    ['north','south'],['declined','approved'])
  prove('I recommended renewal of three service contracts and cancellation of a fourth. The sales manager accepted the renewal recommendations but deferred the cancellation decision.',
    ['I made recommendations only.','The manager did not decide whether to cancel the fourth contract.'],
    'The manager accepted my three contract renewal recommendations and left my recommendation to cancel the fourth contract pending.',
    ['three','four'],['fourth','third'],['pending','approved'])
})

test('permission requires the exact precondition, recipient, channel or reading location',()=>{
  prove('I cleared the placement agency to call my current manager once I had accepted a written contract, with no contact before then.',
    ['A written contract is required.','My acceptance must precede the call.'],
    'The agency has my go-ahead to call my manager as soon as I accept the written contract.',
    ['accept','receive'],['written','verbal'])
  prove("I told Ravi he could send my design portfolio to Ardent's review committee through the hiring system only, even if a member asked for a paper copy.",
    ["Ravi may share the portfolio with Ardent's committee.",'The system is the sole permitted channel.'],
    'Ravi has my permission to send the committee my portfolio through the system if a member requests a copy.',
    ['Ravi','Lee'],['through the system','in print'])
  prove('I agreed that the five internal auditors on the budget panel could read my expense report in the secure office, but the external auditors were excluded.',
    ["Access is limited to the panel's five internal auditors.",'Reading must take place in the secure office.'],
    "I allowed the panel's internal auditors to consult my report in the secure office.",
    ['internal','external'],['secure office','lobby'])
})
