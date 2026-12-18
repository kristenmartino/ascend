// Derive a full restatement from one approved record. No free-form text
// from the draft is carried forward, including after a matched clause.
const clean=s=>s.trim().replace(/[’‘]/g,"'").replace(/\s+/g,' ').replace(/\.$/,'')
const head=s=>s.split(' ').at(-1)
// A shortened noun phrase must not drop a restriction, denial or joint actor.
const restricted=/\b(?:no|not|never|non|unless|except|only|without|before|after|until|or|and|former|interim|temporary|acting|conditional|tentative|tentatively|unapproved|pending|restricted|initial|initially|expired|proposed|draft|unconfirmed|unofficial|partly|partially)\b/
const simple=s=>!restricted.test(s)
const multiple=s=>/^(?:[2-9]|[1-9]\d{1,5}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/.test(s)

function participation(s,limits){
  // Ownership of the recurring schedule is distinct from sole ownership
  // of a particular plan. Both refer to the same event type.
  const help=/^I owned the (daily|weekly|monthly|annual) ([a-z]+) (schedule|calendar) and helped the ([a-z ]+) plan the ([a-z ]+)$/.exec(s)
  if(help){
    const [,frequency,event,record,actor,work]=help
    if(simple(event)&&head(work)===event&&limits.has(`The ${actor} alone owned the ${work} plan`)&&limits.has('I did not own that plan'))
      return `I owned the ${frequency} ${record}, but I only assisted with the ${work} plan`
  }
  const chair=/^I collected agenda items for the (daily|weekly|monthly|annual) ([a-z ]+) meeting and sent the agenda to the ([a-z ]+)\. The ([a-z ]+) chaired the meeting$/.exec(s)
  if(chair){
    const [,frequency,subject,recipients,actor]=chair
    if(simple(subject)&&limits.has('I supported meeting preparation only')&&limits.has('I did not chair or co-chair the meeting'))
      return `I gathered topics and circulated the ${frequency} agenda to the ${recipients} for a meeting chaired by the ${actor}`
  }
  const record=/^I served as the recording (secretary|clerk) for a ([a-z ]+)\. I recorded a unanimous vote to (reject|approve) (?:a|an) ([a-z ]+) and did not vote myself$/.exec(s)
  if(record){
    const [,role,group,action,item]=record
    if(limits.has('My role was nonvoting')&&limits.has(`The voting members unanimously ${action==='reject'?'opposed':'approved'} the ${item}`))
      return `As a nonvoting ${role}, I documented the ${group}'s unanimous ${action==='reject'?'rejection':'approval'} of the ${item}`
  }
}

// Keep both sides of a handoff. Do not promote detection, assistance or
// temporary coverage into control of the underlying activity.
function support(s,limits){
  const flag=/^I checked proposed ([a-z ]+) for repeat ([a-z]+) before each of ([a-z0-9]+) (rounds|sessions|meetings|shifts)$/.exec(s)
  if(flag){
    const [,list,item,count,events]=flag
    const role=[...limits].map(x=>/^Only the ([a-z ]+) could change the ([a-z]+)$/.exec(x)).find(Boolean)
    if(simple(list)&&simple(item)&&multiple(count)&&role&&role[2]===head(list)&&limits.has('I flagged possible repeats')&&
      limits.has(`I made no changes to the ${role[2]}`))
      return `I flagged possible repeat ${item} before ${events} began, leaving changes to the ${role[1]}`
  }
  const cover=/^I scheduled (?:guest |visiting )?([a-z]+) for an? ([a-z ]+) and (moderated|facilitated|coordinated) (one|two|three|four|five) ([a-z]+) while the ([a-z ]+) was away$/.exec(s)
  if(cover){
    const [,group,event,action,count,tasks,owner]=cover
    const role=action.slice(0,-2)+'or',times=count==='two'?'twice':count==='one'?'once':count+' times'
    if(simple(event)&&simple(owner)&&limits.has(`I had no standing ${role} appointment`)&&
      limits.has(`My ${action.slice(0,-2)}ion was restricted to those ${count} ${tasks}`))
      return `I scheduled ${group} and filled in as ${role} ${times} without holding a permanent ${role} role`
  }
  const exercise=/^I helped an? ([a-z ]+) (mark|plot|map) (proposed [a-z ]+) on a scale model during an? ([a-z]+) workshop$/.exec(s)
  if(exercise){
    const [,crew,verb,objects,session]=exercise
    const site=[...limits].map(x=>/^I did not ([a-z]+) any ([a-z]+) on the physical ([a-z]+)$/.exec(x)).find(Boolean)
    if(site&&site[1]===verb&&site[2]===head(objects)&&limits.has('The exercise was confined to the model'))
      return `During ${session} I assisted the ${crew} with ${verb==='mark'?'marking':verb+verb.at(-1)+'ing'} ${objects} on a model of the ${site[3]}`
  }
  const shifts=/^I compiled the (morning|afternoon|evening) ([a-z ]+) totals for ([a-z0-9]+) ([a-z]+) ([a-z]+)\. My ([a-z]+) compiled the (morning|afternoon|evening) totals for those same \5$/.exec(s)
  if(shifts){
    const [,mine,measure,n,category,units,other,theirs]=shifts
    if(mine!==theirs&&multiple(n)&&limits.has(`I covered ${mine}s exclusively`)&&limits.has('Both of us contributed to the daily report'))
      return `My contribution to the daily ${category} report covered ${mine} ${measure} totals on all ${n} ${units}. A ${other} supplied the ${theirs} figures`
  }
}

function decisions(s,limits){
  // A sign-off on an input does not transfer to the thing submitted later.
  const handoff=/^I submitted a preliminary ([a-z ]+) to the ([a-z ]+) after the ([a-z ]+) signed off on the ([a-z ]+)$/.exec(s)
  if(handoff){
    const [,draft,recipient,actor,input]=handoff
    const receiver=head(recipient)
    if(simple(recipient)&&draft!==input&&actor!==recipient&&limits.has(`The ${actor} approved only the ${input}`)&&
      limits.has(`The ${receiver} received the ${draft} but had not approved it when my assignment ended`))
      return `Once the ${actor} approved the ${input}, I sent the preliminary ${draft} to the ${receiver} for review`
  }
  const translation=/^I translated the approved ([a-z ]+) into ([A-Z][a-z]+)\. The ([a-z ]+) had approved the ([A-Z][a-z]+) original before I began$/.exec(s)
  if(translation){
    const [,document,target,actor,original]=translation
    if(target!==original&&limits.has(`The ${head(actor)} did not review my ${target} translation`)&&limits.has(`Approval was confined to the ${original} text`))
      return `I prepared ${/^[AEIOU]/.test(target)?'an':'a'} ${target} translation of the ${document} after the ${actor} approved the ${original} version`
  }
  const refusal=/^I assembled the ([a-z ]+) and asked the ([a-z ]+) to approve them\. The ([a-z ]+) declined the request because ([a-z0-9 ]+)$/.exec(s)
  if(refusal){
    const [,item,actor,person,reason]=refusal
    if(simple(actor)&&(actor===person||head(actor)===person)&&limits.has(`The ${person} made the refusal`)&&
      limits.has(`I did not have authority to approve or reject ${head(item)}`))
      return `The ${actor} withheld approval for the ${item} I compiled because ${reason}`
  }
}

// A proposal can have several dispositions. Derive the accepted object
// and the rejected or deferred object independently, in source order.
function splitDecision(s,limits){
  const split=/^I prepared an? ([a-z ]+) proposal for the ([a-z]+) ([a-z]+) ([a-z]+) and the ([a-z]+) \3 \4\. The ([a-z ]+) approved changes in the \2 \4 and rejected them in the \5 \4$/.exec(s)
  if(split){
    const [,subject,yes,kind,unit,no,actor]=split
    if(yes!==no&&limits.has(`The proposal covered both ${unit}s`)&&limits.has(`Approval was granted for one ${unit} only`))
      return `Of the two ${kind} ${unit}s in my ${subject} proposal, the ${actor} approved changes only in the ${yes} and declined them in the ${no}`
  }
  const pending=/^I recommended renewal of (two|three|four) ([a-z ]+) (lease|contract|subscription|license)s and cancellation of a (third|fourth|fifth)\. The ([a-z ]+) accepted the renewal recommendations but deferred the cancellation decision$/.exec(s)
  if(pending){
    const [,n,category,unit,position,actor]=pending
    if(({two:'third',three:'fourth',four:'fifth'})[n]===position&&simple(actor)&&simple(category)&&limits.has('I made recommendations only')&&
      limits.has(`The ${head(actor)} did not decide whether to cancel the ${position} ${unit}`))
      return `The ${head(actor)} accepted my ${n} ${unit} renewal recommendations and left my recommendation to cancel the ${position} ${unit} pending`
  }
}

function permissions(s,limits){
  // A condition on the grant (acceptance) is stronger than mere receipt.
  const contact=/^I cleared the ([a-z ]+) to (call|contact|email) my current ([a-z]+) once I had accepted an? written ([a-z]+), with no contact before then$/.exec(s)
  if(contact){
    const [,actor,verb,person,document]=contact
    if(simple(actor)&&limits.has(`A written ${document} is required`)&&limits.has(`My acceptance must precede the ${verb}`))
      return `The ${head(actor)} has my go-ahead to ${verb} my ${person} as soon as I accept the written ${document}`
  }
  const channel=/^I told ([A-Z][a-z]+) (?:he|she|they) could send my ([a-z ]+) to ([A-Z][a-z]+)'s ([a-z ]+) through the ([a-z ]+) only, even if an? ([a-z]+) asked for an? ([a-z]+) copy$/.exec(s)
  if(channel){
    const [,person,item,owner,audience,route,requester,alternative]=channel
    if(simple(item)&&simple(audience)&&simple(route)&&alternative!==head(route)&&
      limits.has(`${person} may share the ${head(item)} with ${owner}'s ${head(audience)}`)&&limits.has(`The ${head(route)} is the sole permitted channel`))
      return `${person} has my permission to send the ${head(audience)} my ${head(item)} through the ${head(route)} if a ${requester} requests a copy`
  }
  const group=/^I agreed that the ([a-z0-9]+) ([a-z]+) ([a-z]+) on the ([a-z ]+) could read my ([a-z ]+) in the ([a-z ]+), but the ([a-z]+) \3 were excluded$/.exec(s)
  if(group){
    const [,n,included,people,team,item,place,excluded]=group
    if(included!==excluded&&simple(item)&&simple(team)&&multiple(n)&&limits.has(`Access is limited to the ${head(team)}'s ${n} ${included} ${people}`)&&
      limits.has(`Reading must take place in the ${place}`))
      return `I allowed the ${head(team)}'s ${included} ${people} to consult my ${head(item)} in the ${place}`
  }
}

export function equivalentAgency(e,text){
  if(typeof e?.text!=='string'||typeof text!=='string'||!Array.isArray(e.limits)||!e.limits.every(x=>typeof x==='string'))return false
  const s=clean(e.text),claim=clean(text)
  if(!claim||s.length>500||e.limits.length>3)return false
  const limits=new Set(e.limits.map(clean))
  // Any additional caveat, even on a familiar source, needs review.
  const expected=s.startsWith('I checked proposed ')?3:2
  if(e.limits.length!==expected||limits.size!==expected)return false
  return [participation,support,decisions,splitDecision,permissions].some(derive=>derive(s,limits)===claim)
}
