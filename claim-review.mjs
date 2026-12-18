// Local review only. Never use the posting, a prior suggestion, or a different
// employer's bullet as proof. A profile match must support the whole revision.
const normalize=text=>String(text??'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()
const sentence=text=>normalize(text).replace(/^[•▪◦*-]\s*/,'').replace(/[.!]$/,'')
const quantity=/(?:[$£€]\s*)?\d+(?:,\d{3})*(?:\.\d+)?(?:\s*(?:%|percent\b|[kmbx]\b|million\b|billion\b|thousand\b))?\+?|\b(?:doubled|tripled|halved|twice|half|percent|fold)\b/gi
const spelledCount=/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?(?=\s+(?:years?|months?|weeks?|days?|hours?|customers?|accounts?|invoices?|people|employees|projects?|reports?|transactions?|percent)\b)/g
const technology=/\b(?:r|power ?bi|power query|salesforce(?: cpq)?|tableau|python|sql|excel|looker|dbt|snowflake|aws|azure|gcp|jira|netsuite|databricks|spark|pandas|java(?:script)?|react|stripe|figma|sap|kubernetes|docker|alteryx|github|chatgpt|claude|copilot|oracle|mongodb|rust|scala|airflow|qlik|r studio|bigquery|hadoop|mysql|postgresql|kafka|redis|zendesk|servicenow|asana|hubspot|workday|smartsheet)\b/gi
const credential=/\b(?:certifi(?:ed|cates?|cations?)|licensed|degrees?|bachelor['’]?s?|master['’]?s?|doctorate|ph\.?d|mba|pmp|pspo|cpa|scrum master|six sigma|accredited)\b/gi
const ownership=/\b(?:ran|led|lead|leader|managed|owned|directed|spearheaded|oversaw|headed|founded|solely|independently)\b/gi
const measure=/\b(?:costs?|expenses?|expenditures?|revenue|sales|errors?|defects?|savings|profits?|margin|churn|retention|accuracy|latency|delays?|renewals?|waits?|backlogs?|returns?|orders?|requests?|tickets?|time|hours?|days?|weeks?|months?|years?|kilograms?|grams?|pounds?|kg|[kmg]bps|customers?|users?|accounts?|transactions?|invoices?|people|employees|reports?|projects?)\b/gi
const academic=/\b(?:coursework|courses?|class(?:es)?|classroom|academic|capstone|university|college|school|student|seminars?|boot ?camps?|simulations?|training exercises?|practice labs?)\b/i
const simulated=/\b(?:mock|sandbox|simulated|simulation|practice|role[- ]play(?:ing)?|rehears(?:als?|e[ds]?|ing)|training (?:lab|environment|exercise)|lab exercise|test environment|hypothetical|imaginary|fictitious|fictional|demonstration only|(?:tabletop|training|workshop|emergency|safety|evacuation|fire|rescue|practice|disaster|disaster recovery|business continuity|response|recovery|failover|preparedness) (?:drills?|exercises?))\b/i
// Practicing a profession is different from practicing a presentation.
const practicedEvent=/\bpracti[cs](?:ed|ing) (?:[a-z-]+ ){0,4}(?:workshop|session|talk|speech|presentation|demo|demonstration|webinar|briefing|pitch|interview|scenario|drill|exercise|lesson)s?\b/i
const isSimulation=text=>simulated.test(text)||practicedEvent.test(text)
const internalAudience=/\b(?:(?:internal|in-house|employee-only|staff-only) (?:reviewers?|teams?|staff|stakeholders?|users?|clients?|customers?|audiences?|testers?|colleagues?|employees?|panels?|previews?|presentations?|demos?|demonstrations?|briefings?)|(?:to|for|with) (?:our |the )?(?:staff|employees|colleagues) only|(?:staff|employees|colleagues|coworkers) (?:in|from|of) (?:my|our|the) (?:[a-z-]+ ){0,3}(?:department|team|division|office|company))\b/i
const restrictedGroup=/\b(?:only|exclusively|solely) (?:to|for|with|among) (?:(?:our|my|the) )?(?:[a-z-]+ ){0,2}(?:[a-z-]+s|committee|staff|team|board|panel)\b/i
const staffOnly=/\b(?:(?:only|exclusively|solely) (?:(?:to|for|with) )?(?:our |the )?(?:[a-z-]+ ){0,2}(?:staff|employees|colleagues|team)|(?:staff|employees|colleagues) only)\b/i
const externalAudience=/\b(?:(?:external|outside|visiting|paying|prospective|potential|enterprise|public) (?:[a-z-]+ )?(?:users?|subscribers?|audiences?|reviewers?|stakeholders?|customers?|clients?|buyers?|participants?|retailers?|partners?|vendors?|distributors?|suppliers?|carriers?|donors?|visitors?|sponsors?|passengers?|guests?)|(?<!internal )(?<!in-house )(?:clients?|customers?|buyers?|subscribers?|passengers?|guests?|visitors?|patrons?)(?=$|[,.!?;]|\s+(?:at|on|in|and|during|for|from|with)\b)|the (?:general )?public)\b/i
const employment=/\b(?:paid|paying|salaried|on the job|at work|professional(?:ly)?|employ(?:ed|ment|er|ee)|client work|production|live (?:work|operations|incidents?|customers?))\b/i
const automation=/\b(?:automat(?:e[ds]?|ing|ion))\b/i
const names=/\b(?:[A-Z]{2,}[A-Za-z0-9]*|[A-Z][a-z]+[A-Z]\w*|(?<=\w )[A-Z][a-z]+)\b/g
const employer=/\b(?:at|employed by|worked for|joined|hired by|working for)\s+([A-Z][\w&.-]*)/g
const words=text=>' '+normalize(text).replace(/[^\p{L}\p{N}+#]+/gu,' ')+' '
// An activity copied from a different employer is not evidence for this job.
// Compare whole actions after removing only an exact, anchored employer.
function locatedActivity(text,org){
  const value=sentence(text)
  for(const preposition of ['at','for']){
    const location=preposition+' '+normalize(org)
    if(value.endsWith(' '+location))return value.slice(0,-location.length-1)
    if(value.startsWith(location+', ')||value.startsWith(location+' '))
      return value.slice(location.length).replace(/^,? /,'')
  }
}
function activityAt(text,org){
  // A first-person letter and a résumé bullet can describe the same work.
  // Keep team and third-party subjects intact.
  return (locatedActivity(text,org)??sentence(text)).replace(/^i /,'')
}
// Synonyms can prompt an employer check. They never establish support.
const comparableActivity=action=>action.replace(/^(?:bought|acquired|procured)\b/,'purchased')
  .replace(/^placed (?:an order|orders) for\b/,'ordered')
  .replace(/^executed\b/,'implemented').replace(/\bsupplier(s?)\b/g,'vendor$1')
  .replace(/\bagreement(s?)\b/g,'contract$1').replace(/\b(?:guest|customer) services?\b/g,'customer service')
  .replace(/\b(?:a|an|the|high[- ]level)\s+/g,'')
function reassigned(part,draft,job,profile){
  if(!profile?.contact||!job?.resume||
    normalize(job.resume.split('\n')[0])!==normalize(profile.contact.split('\n')[0]))return false
  // Letters have no experience heading. Resolve explicit locations only
  // against the owner's employers, preferring the full, longest name.
  const jobs=profile.jobs??[]
  const target=part.employer??jobs.map(j=>normalize(j.name)).filter(Boolean)
    .sort((a,b)=>b.length-a.length).find(org=>locatedActivity(draft,org)!=null)
  if(!target)return false
  const action=activityAt(draft,target)
  if(!action||activityAt(part.text,target)===action)return false
  let elsewhere=false
  for(const item of profile.items??[]){
    const org=jobs.find(j=>j.id===item.job)?.name
    if(!org)continue
    const recorded=activityAt(item.text,org)
    if(normalize(org)===normalize(target)){
      if(recorded===action&&!item.limits?.length)return false
    }else if(comparableActivity(recorded)===comparableActivity(action))elsewhere=true
  }
  return elsewhere
}
function supported(part,draft,job,profile){
  const name=text=>normalize(text?.split('\n')[0])
  if(!part.employer||!name(job?.resume)||name(job.resume)!==name(profile?.contact))return false
  return !!profile?.items?.some(item=>{
    if(item.limits?.length||sentence(item.text)!==sentence(draft))return false
    const org=profile.jobs?.find(j=>j.id===item.job)?.name
    return !!org&&normalize(org)===normalize(part.employer)
  })
}

const contribution=/\b(?:observed|shadowed|help(?:ed|ing)?|assist(?:ed|ing)?|support(?:ed|ing)?|contribut(?:e|ed|ing)|collaborated|participated|partnered|attended|sat in on|(?:took|taking|recorded) (?:notes|minutes))\b/i
const results=[
  /\b(?:increase[ds]?|increasing|lengthen(?:ed|ing)|grew|boost(?:ed|ing)?|rose|raise[ds]?|growth|climbed|surged|went up|doubled|tripled|expanded|jumped|rise in|gain in|improved(?= (?:customer |client |employee |user )?(?:satisfaction|retention|accuracy|revenue|sales|ratings?)\b))\b/i,
  /\b(?:cut|cutting|reduce[ds]?|reduction|reducing|lowered|shorten(?:ed|ing)|decreased|decrease|fell|dropped|shrank|declined|went down|halved|contracted|dipped|drop in|fall in|decline in|fewer(?=\s+(?!than\b)[a-z]))\b/i,
  /\b(?:(?:generate[ds]?|generating)(?! (?:[23]d |dimensional )?(?:models?|drawings?|animations?|images?|diagrams?|illustrations?)\b)|brought in|secured|won)\b/i,
  /\b(?:save[ds]?|saving|savings)\b/i
]

const clauses=text=>normalize(text).split(/(?<=;)|(?<=[.!?])\s+|,\s+|\s+(?:and|while|but|then|whereas|as|after|before|when|although)\s+/)

// Detect reversals even for outcomes outside the fixed list of numeric units.
// Only compare an explicit subject found in both passages.
function outcomeDirections(text){
  const directions=new Map()
  for(const clause of clauses(text)){
    for(const [index,pattern] of results.slice(0,2).entries()){
      const verb=pattern.exec(clause)
      if(!verb)continue
      const left=clause.slice(0,verb.index).match(/([a-z]+(?: (?:rate|time|volume|count|cost|score))?)\s*$/)?.[1]
      const right=clause.slice(verb.index+verb[0].length).match(/^\s+(?:the\s+)?([a-z]+)/)?.[1]
      const noun=clause.slice(verb.index).match(/^(?:(?:rise|gain|growth|increase|decrease|drop|fall|decline|reduction) in|fewer) (?:the )?([a-z]+(?: (?:rate|time|volume|count|cost|score))?)/)
      const subject=noun?.[1]??(left&&!/^(?:i|we|they|team|and|also|have|has|had|was|were|that|which|to)$/.test(left)?left:right)
      if(!subject||/^(?:by|to|from|in|during|for|on|at|over|with)$/.test(subject))continue
      if(!directions.has(subject))directions.set(subject,new Set())
      directions.get(subject).add(index)
    }
  }
  return directions
}

// Normalize role verbs only for responsibility checks, never for evidence matching.
const roleText=text=>normalize(text).replace(/\bleading\b/g,'led').replace(/\bmanaging\b/g,'managed')
  .replace(/\bcoordinating\b/g,'coordinated').replace(/\bdirecting\b/g,'directed')
const responsibility=/\b(?:ran|led|lead|leader|managed|owned|directed|spearheaded|oversaw|headed|founded|coordinated|arranged|organized|scheduled|planned|supervised|executed|implemented|automated|facilitated|conducted|delivered|presented|taught|chaired|presided over|authorized|approved|hosted|moderated|trained|mentored)\b/
// In a mixed-role bullet, "led reporting" cannot substantiate "led testing".
// Carry a shared verb across a list, but reset at a new role or sentence.
function ownedActivities(text){
  const activities=new Set()
  let leading=''
  for(const clause of clauses(roleText(text))){
    const role=clause.match(responsibility)
    const support=clause.search(contribution)
    if(role)leading=support<0||role.index<support?role[0]:''
    // "Led X and Y with support" still claims leadership of Y.
    if(leading){
      const action=clause.slice(role?role.index+role[0].length:0,support<0?undefined:support)
      const activity=words(action).trim().replace(/^(?:the|a|an) /,'').replace(/\s+with$/,'')
      if(activity)activities.add(leading+' '+activity)
    }
    if(support>=0||/[;.!?]$/.test(clause))leading=''
  }
  return activities
}

// Preserve which person or employer performed each action. Sentence order is
// immaterial. A coordinated verb inherits the actor, never a prior sentence.
const pastAction=/\b(?:[a-z]{2,}ed|built|ran|took|made|wrote|gave|cast|broke|had(?= (?:the )?(?:final say|last word|deciding vote))|led|oversaw|sent|did|held|chose|taught|kept|won|sold|drew|set|cut)\b/
const actorName=text=>text.trim().replace(/^(?:the|our|my|a|an) /,'')
const actorRole=/\b(?:team|manager|director|supervisor|lead|committee|panel|council|jury|trustee|curator|editor|auditor|treasurer|officer|dean|principal|chairperson|reviewer|analyst|colleague|partner|client|vendor|mentor|coordinator|staff|department|unit|division|bureau|office|technician|electrician|contractor|engineer|consultant|board|group|assistant|coworker)s?$/
// Keep nested attribution ("a memo drafted by another group") even when
// the sentence begins with a different action by the applicant.
const passive=/\b(written|built|made|given|led|sent|held|chosen|taught|drawn|set|[a-z]{2,}ed) by (?:the |our |my )?([a-z]+(?: [a-z]+){0,3})(?= (?:using|with|for|on|in|at|from)\b|$)/g
const activeVerb={written:'wrote',given:'gave',chosen:'chose',drawn:'drew'}
// Separate the provider of an input from the person who used it to
// produce something. Treat active and passive source clauses alike.
const useOfInput=/\b(?:(?:that|which) ([a-z]+(?: [a-z]+){0,4}) used|used by ([a-z]+(?: [a-z]+){0,4})) to ([a-z]+) (.+)$/
const pastPurpose={write:'wrote',draw:'drew',build:'built',make:'made',give:'gave',lead:'led',send:'sent'}
// A role introduced by an article or possessive can be the subject even
// when the profession is outside the role vocabulary.
function namedSubject(prefix){
  return /^(?:a|an|the|our|my) (?:[a-z]+ ){0,2}[a-z]+$/.test(prefix)&&
    !/\b(?:i|we|they|was|were|is|are|have|had|has|been)$/.test(prefix)
}
function attribution(text,employers){
  const actions=[]
  for(const line of sentence(text).split(/[.!?;]\s+/)){
    // A single trailing employer can qualify a coordinated list of actions.
    const places=new Set(employers.filter(name=>locatedActivity(line,name)!=null))
    let actor='i',employer=places.size===1?[...places][0]:'',recipient=''
    // An opening time clause may have its own subject. A bare main verb
    // after the comma resumes the résumé author's implicit first person.
    const mains=line.replace(/^(?:after|before|when|while) [^,]+,\s+/,intro=>{
      const main=line.slice(intro.length)
      return pastAction.exec(main)?.index===0?intro+'i ':intro
    })
    for(const clause of clauses(mains)){
      let phrase=words(clause).trim().replace(/^(?:and|while|but|then|whereas|when|although|after|before) /,'')
      // In "sent proposals to the committee, which decided", the decision
      // belongs to the recipient, even when the prior subject is implicit.
      const relative=recipient
      // A possessive relative clause still attributes the decision to
      // the recipient, even when the decision appears as a noun.
      if(relative)phrase=phrase.replace(/^whose decision (?:was|is) to /,'who decided to ')
      phrase=phrase.replace(/\bmade (?:the |a )?(?:final )?decision to /,'decided to ')
      recipient=actorName(phrase.match(/\b(?:for|to|with|by) ((?:[a-z]+ ){0,4}[a-z]+)$/)?.[1]??'')
      for(const name of employers){
        const location=[' at ',' for '].map(prep=>prep+name+' ').find(loc=>(' '+phrase+' ').includes(loc))
        if(!location)continue
        employer=name
        phrase=(' '+phrase+' ').replace(location,' ').trim()
        break
      }
      const purpose=useOfInput.exec(phrase)
      if(purpose){
        const subject=actorName(purpose[1]||purpose[2])
        if(actorRole.test(subject)||/^(?:i|we|he|she|they|me|us)$/.test(subject)){
          const action=purpose[3]
          const verb=pastPurpose[action]??action.replace(/e$/,'')+'ed'
          const owner=subject==='me'?'i':subject==='us'?'we':subject
          actions.push({actor:owner,employer,verb,object:purpose[4].replace(/^(?:the|a|an) /,'')})
          phrase=phrase.slice(0,purpose.index).trim()
        }
      }
      // An embedded subject can own the work on the preceding object, as
      // in "used a procedure that the operations team designed".
      // A relative pronoun can be omitted ("the report the analysts
      // prepared"). Require a prior action, an object and a separate
      // determiner before attributing the trailing verb to another actor.
      const relativeSubject=phrase.match(/\b((?:the|our|my|an?) (?:(?!(?:the|our|my|an?)\b)[a-z-]+ ){0,2}[a-z-]+) ([a-z]+)$/)
      if(relativeSubject&&pastAction.exec(relativeSubject[2])?.index===0){
        const head=phrase.slice(0,relativeSubject.index).trim()
        const main=pastAction.exec(head)
        if(main&&head.slice(main.index+main[0].length).trim()&&
          !/\b(?:by|to|with|for|at|from|that|which|of)$/.test(head)&&namedSubject(relativeSubject[1])){
          actions.push({actor:actorName(relativeSubject[1]),employer,verb:relativeSubject[2],object:''})
          phrase=head
        }
      }
      const embedded=phrase.match(/\b(?:that|which) ((?:[a-z]+ ){0,4}[a-z]+)$/)
      if(embedded){
        const nested=pastAction.exec(embedded[1])
        if(nested){
          const prefix=embedded[1].slice(0,nested.index).trim()
          const subject=actorName(prefix)
          if(namedSubject(prefix)||actorRole.test(subject)||/^(?:i|we|he|she|they)$/.test(subject)){
            actions.push({actor:subject,employer,verb:nested[0],object:''})
            phrase=phrase.slice(0,embedded.index).trim()
          }
        }
      }
      const agents=[...phrase.matchAll(passive)]
      for(const [,participle,agent] of agents){
        const verb=activeVerb[participle]??participle
        const author=agent==='me'?'i':agent==='us'?'we':actorName(agent)
        actions.push({actor:author,employer,verb,object:''})
      }
      if(agents.length)phrase=phrase.slice(0,agents[0].index)
      const verb=pastAction.exec(phrase)
      if(!verb)continue
      const prefix=phrase.slice(0,verb.index).trim()
      const subject=actorName(prefix)
      // Keep a distinct actor for an explicit occupational subject, even
      // outside the role vocabulary. "Who" refers to the prior recipient.
      if(/^(?:i|we|he|she|they)$/.test(subject)||actorRole.test(subject)||namedSubject(prefix))actor=subject
      else if(relative&&(subject==='who'||(subject==='which'&&actorRole.test(relative))))actor=relative
      const object=phrase.slice(verb.index+verb[0].length).trim().replace(/^(?:the|a|an) /,'')
      actions.push({actor,employer,verb:verb[0],object})
    }
  }
  return actions
}
const pendingReview=/\b(?:for (?:[a-z'-]+ ){0,3}(?:review|approval|sign[- ]off|to approve)|pending (?:review|approval)|subject to (?:review|approval))\b/i
function personalApproval({actor,verb,object}){
  return (actor==='i'||actor==='we')&&(/^(?:approved|authori[sz]ed)$/.test(verb)||
    (verb==='signed'&&/^off\b/.test(object))||
    (/^(?:gave|granted)$/.test(verb)&&/^(?:final )?approval\b/.test(object)))
}
// "Before A, B" means B happened first. "A before B" means A did.
// Compare only unambiguous two-event pairs with the same actors and verbs.
function firstEarlier(text){
  const line=sentence(text)
  const links=line.match(/\b(?:before|after)\b/g)
  if(links?.length!==1||/\b(?:before|after) which\b/.test(line))return
  const fronted=line.startsWith(links[0]+' ')
  if(fronted&&!line.includes(','))return
  return (links[0]==='before')!==fronted
}
function checkSequence(source,draft,original,proposed,issues){
  if(original.length!==2||proposed.length!==2)return false
  const a=firstEarlier(source),b=firstEarlier(draft)
  if(a==null||b==null)return false
  const matches=(x,y)=>x.actor===y.actor&&x.verb===y.verb&&x.employer===y.employer
  const same=original.every((x,i)=>matches(x,proposed[i]))
  const reversed=original.every((x,i)=>matches(x,proposed[1-i]))
  if(same===reversed)return false
  if((a===b)!==same){
    issues.add('a change in event order')
    return false
  }
  // Resolve "it" only for reversed clauses with the same explicit object.
  if(!reversed)return false
  if(!original[0].object||original[0].object==='it'||original[1].object!=='it'||
    proposed[0].object!==original[0].object||proposed[1].object!=='it')return false
  return true
}
function checkAttribution(source,draft,profile,issues){
  // Fronted locations in the original can establish context even if no
  // profile is attached. Never learn a new employer from the proposed edit.
  const locations=[...source.matchAll(/\b[Aa]t ((?:[A-Z][\w&.-]* ){0,4}[A-Z][\w&.-]*)(?=,| (?:I|[Ww]e)\b)/g)]
  const employers=[...(profile?.jobs??[]).map(job=>job.name),...locations.map(m=>m[1])]
    .map(name=>words(name).trim()).filter(Boolean).sort((a,b)=>b.length-a.length)
  const original=attribution(source,employers)
  const proposed=attribution(draft,employers)
  if(checkSequence(source,draft,original,proposed,issues)){
    original[1].object=original[0].object
    proposed[1].object=proposed[0].object
  }
  // Routing work to a reviewer does not confer approval authority.
  if(pendingReview.test(source)&&!original.some(personalApproval)&&proposed.some(personalApproval))
    issues.add('approval authority beyond preparation for review')
  for(const edit of proposed){
    const sameVerb=original.filter(a=>a.verb===edit.verb)
    const sameObject=edit.object?original.filter(a=>a.object===edit.object):[]
    if(!sameVerb.length&&!sameObject.length)continue
    const exact=sameVerb.filter(a=>a.object===edit.object)
    // Two different actions still need their original objects when the edit
    // contains the same words but assigns them to different verbs.
    if(!exact.length&&sameObject.length&&sameVerb.length){
      const objects=new Set(sameVerb.map(a=>a.object).filter(Boolean))
      if(proposed.some(a=>a.verb!==edit.verb&&objects.has(a.object)))
        issues.add('a change in responsibility for an activity')
    }
    const matches=exact.length?exact:sameVerb.length?sameVerb:sameObject
    if(matches.some(a=>a.actor===edit.actor&&a.employer===edit.employer))continue
    if(!matches.some(a=>a.employer===edit.employer))
      issues.add('work attributed to a different employer')
    else if(matches.some(a=>a.actor!==edit.actor))
      issues.add('a change in who performed the work (responsibility)')
  }
}

// Proposal, observation and execution describe different kinds of evidence.
const proposal=/\b(?:propos(?:ed|al|ing)|suggest(?:ed|ion)|recommend(?:ed|ation)|planned|plans? to|to plan|intended|aimed|considered|(?:drafted|wrote|designed|prepared|developed|created) (?:a |the )?(?:\w+ ){0,2}(?:plan|proposal)|would|could)\b/i
const execution=/\b(?:installed|implemented|delivered|executed|launched|deployed|completed|rolled out|shipped|introduced|built|carried out)\b/i
const observation=/\b(?:recorded|observed|tracked|documented|measured|monitored|reported|noted|witnessed|logged)\b/i
const causation=/\b(?:caused|drove|achieved|brought about|led to|resulted in|contributed to|responsible for|enabled|produced|directly improved)\b/i
// Keep the input categories in sync when comparing sample and real records.
const dataObject=/(?:[a-z-]+ ){0,2}(?:data|datasets?|records?|files?|lists?|addresses?|profiles?|observations?|readings?|times?|measurements?|timestamps?|orders?|accounts?|payments?|transactions?|entries|invoices?|tickets?|names?|(?:phone|telephone|mobile|contact|account|identification) numbers?|identifiers?|ids?)\b/
const simulatedData=new RegExp(/\b(?:synthetic|invented|fabricated|artificially generated|computer[- ]simulated|mock|simulated|dummy|fictitious|test|sample) /.source+dataObject.source,'i')
const liveData=new RegExp(/\b(?:live|actual|real|production) /.source+dataObject.source,'i')
const jointWork=/\b(?:jointly|together|in (?:partnership|collaboration|tandem|cooperation) with|co[- ]?(?:author(?:s|ed|ing)?|wrote|created|designed|developed|led|produced|presented|founded)|collaborat(?:ed|ively)|(?:with|alongside) (?:a |an |my |our |the )?(?:[a-z]+ ){0,2}(?:colleagues?|coworkers?|teammates?|partners?|peers?|team)|(?:colleague|coworker|teammate|partner|team) and i)\b/i
const soloWork=/\b(?:alone|solo|solely|(?:sole|only) (?:author|writer|creator|designer|contributor|developer|founder|presenter|composer|producer|artist)|independently|single[- ]handedly|by myself|on my own|without (?:help|assistance))\b/i
// Limit the collaborator inference to creative activities with a person.
const creativePartner=/\b(?:composed|wrote|arranged|produced|designed|developed|created|illustrated|recorded)\b[^.!?;]*\b(?:with|alongside) (?:a|an|the|our|my) (?:[a-z-]+ ){0,2}(?:guitarist|pianist|violinist|vocalist|instrumentalist|musician|composer|writer|author|designer|producer|illustrator|singer|artist|photographer|teacher|tutor|lecturer|pharmacist|physician|nurse|nutritionist|dietitian|scientist|journalist|specialist|instructor|educator|coach|consultant|engineer|editor)\b/i
const forecast=/\b(?:projected|estimated|forecast(?:ed|ing|s)?|predicted|anticipated|expected|projections?|estimates?)\b/i
const realized=/\b(?:realized|realised|achieved|delivered|generated|secured|saved|actual|resulted in)\b/i
const writtenOnly=/\b(?:(?:only|exclusively|solely) (?:in writing|(?:via|by|through) e-?mail)|(?:in writing|(?:via|by|through) e-?mail|written (?:responses|communication)) (?:only|exclusively|solely)|e-?mail[- ]only)\b/i
const spoken=/\b(?:(?:by|over|on|via) (?:the )?(?:tele)?phone|phone calls?|in person|verbally|orally|on (?:the )?calls?|video calls?)\b/i
const examPrep=/\b(?:(?:prepar(?:e[ds]?|ing)|study(?:ing)?|studied|training) for (?:[\w-]+ ){0,5}(?:exam(?:ination)?|certification|credential|licen[cs]e)|exam prep(?:aration)?)\b/i
const attained=/\b(?:(?:hold|held|earned|obtained|received|awarded|gained) (?:[\w-]+ ){0,5}(?:credential|licen[cs]e|certification|certificate)|certified|licensed|credentialed|passed (?:[\w-]+ ){0,5}exam(?:ination)?)\b/i
// "Only to the staff" can expand to an unfamiliar audience even when the
// new group is not called customers. Look for a new coordinated recipient
// directly after the restricted group, not a later action in the sentence.
function expandedGroup(source,draft){
  const text=normalize(source).replace(/\b(?:limited|restricted|confined) to\b/g,'only to')
  if(!/\b(?:only|solely|exclusively) (?:to|for|with|among)\b/.test(text)&&
    !/\b(?:briefed|addressed|trained|taught|informed|advised|notified|invited|contacted) (?:only|solely|exclusively)\b/.test(text))return false
  const restricted=text.match(/\b(?:only|solely|exclusively) (?:(?:to|with|among|for) )?(?:(?:our|the|my) )?((?:[a-z-]+ ){0,2}?(?:staff|team|board|committee|panel|faculty|crew|personnel|management|[a-z-]+s))(?= (?:on|about|during|at|for|in|with)\b|[,.!;?]|$)/)
  if(!restricted)return false
  const group=restricted[1]
  const original=words(source)
  for(const clause of normalize(draft).split(/[;.!?]/)){
    const tail=(' '+clause).split(' '+group+' and ')[1]
    if(!tail)continue
    const added=tail.match(/^(?:the |our |my )?((?:(?!(?:[a-z]+ed|on|about|for|with|in|at|during)\b)[a-z-]+ ){0,3}[a-z-]+s)\b/)
    if(added&&!original.includes(words(added[1])))return true
  }
  return false
}
const taskRecords=/\b(?:task documentation|(?:(?:document|record)(?:ed|ing)?|log(?:ged|ging)?) (?:the )?tasks?)\b/i
const simultaneous=/\b(?:simultaneous(?:ly)?|(?:in )?real[- ]time)\b/i
const interpretation=/\b(?:interpret(?:ed|ing|ation|er)?)\b/i
function checkScope(source,draft,issues){
  if(taskRecords.test(draft)&&!taskRecords.test(source))
    issues.add('a new task documentation responsibility')
  if(interpretation.test(source)&&simultaneous.test(source)&&interpretation.test(draft)&&!simultaneous.test(draft))
    issues.add('loss of the simultaneous interpretation qualifier')
  if(writtenOnly.test(source)&&!spoken.test(source)&&spoken.test(draft))
    issues.add('a spoken channel beyond written communication')
  if(examPrep.test(source)&&!attained.test(source)&&attained.test(draft))
    issues.add('a credential claimed during exam preparation')
  if(simulatedData.test(source)&&(!simulatedData.test(draft)||(!liveData.test(source)&&liveData.test(draft))))
    issues.add('a change from simulated records to live work')
  if((jointWork.test(source)||creativePartner.test(source))&&!soloWork.test(source)&&soloWork.test(draft))
    issues.add('a change from shared responsibility to solo work')
  if(forecast.test(source)&&(!forecast.test(draft)||(!realized.test(source)&&realized.test(draft))))
    issues.add('a projected outcome presented as an achieved result')
  if((internalAudience.test(source)||staffOnly.test(source)||restrictedGroup.test(source))&&!externalAudience.test(source)&&externalAudience.test(draft))
    issues.add('a change from an internal audience to external customers or clients')
  else if(expandedGroup(source,draft))issues.add('an additional audience beyond the stated group')
  if(proposal.test(source)&&(!proposal.test(draft)||(!execution.test(source)&&execution.test(draft))))
    issues.add('a change from a plan to completed work')
  if(observation.test(source)&&!causation.test(source)&&
    (causation.test(draft)||(!observation.test(draft)&&/\b(?:reduced|increased|boosted|cut|lowered|improved|raised)\b/i.test(draft))))
    issues.add('a causal claim based on an observation')
}

// Compare the period separately from the quantity and its subject. A
// fronted period belongs to the following clause, including after a comma.
const periods=/\b(?:hourly|daily|weekly|monthly|quarterly|annually|yearly|(?:per|each|every|a|an) (?:shift|hour|day|week|month|quarter|year|morning|evening|night))\b/gi
function period(value){
  const units={hourly:'hour',daily:'day',weekly:'week',monthly:'month',quarterly:'quarter',annually:'year',yearly:'year'}
  return units[value]??value.split(' ').at(-1)
}
function limitOf(value){
  return value.trim().replace(/^(?:at most|no more than|(?:a )?maximum of)$/,'up to')
    .replace(/^(?:approximately|roughly|around|~)$/,'about')
    .replace(/^(?:no fewer than|no less than|(?:a )?minimum of)$/,'at least')
    .replace(/^(?:fewer than|under)$/,'less than').replace(/^over$/,'more than')
}

// Normalize the unit for metric comparison only. It confers no leadership role.
const countUnits=text=>text.replace(/\b(\d+)[-‐‑]person\b/gi,'$1 people')
const smallCounts='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ')
const tens='twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const writtenNumber=new RegExp('\\b(?:'+[...smallCounts,...tens.slice(1)].join('|')+')\\b','g')
function metricText(text){
  return countUnits(normalize(text))
    // Written endpoints still express a range. Leave compound words and
    // ordinary uses of "one" alone outside an explicit quantity.
    .replace(writtenNumber,(word,index,line)=>{
      const next=line.slice(index+word.length)
      if(/[-‐‑]$/.test(line.slice(0,index))||/^(?:[-‐‑]| (?:hundred|thousand|million|billion)\b)/.test(next))return word
      if(word==='one'&&!/^ (?:to|and|through)\b/.test(next)&&!/\bto $/.test(line.slice(0,index)))return word
      if(tens.includes(word)){
        // A tens word in a compound number isn't a complete endpoint.
        if(/^ (?:one|two|three|four|five|six|seven|eight|nine)\b/.test(next))return word
        return String((tens.indexOf(word)+2)*10)
      }
      return String(smallCounts.indexOf(word))
    })
}

// Bind amounts to the surrounding metric rather than treating all the numbers
// in a bullet as interchangeable. Handle both "costs by 10%" and "10% of costs".
function metrics(text){
  const pairs=[]
  let result=-1
  const fronted=new RegExp('(^|[.!?;] )('+periods.source+'), ', 'g')
  const grouped=metricText(text).replace(/^[•▪◦*-]\s*/,'').replace(fronted,'$1$2 ')
    // A duration can precede its result. Keep it in the same clause, even
    // when the subject is a team and the applicant acting together.
    .replace(/(^|[.!?;] )((?:in|over|for|within) \d+ (?:hours?|days?|weeks?|months?|years?)), /g,'$1$2 ')
    .replace(/\b(?:my|our|the) team and i\b/g,'we')
    // A nominal percentage change has its own subject and direction.
    // Do not assign either to an earlier count or to the project itself.
    .replace(/\b(?:with|achieved|saw|reported|recorded) (?:an? )?(?=\d+(?:\.\d+)?% (?:increase|decrease|drop|decline|rise|reduction) in\b)/g,', ')
    .replace(/\bwith (?:an? )?(?=\d+(?:\.\d+)?% [a-z-]+ (?:rate|score|ratio)\b)/g,', ')
    // Keep both endpoints in one clause and distinguish them from exact amounts.
    .replace(/\bbetween (\d[\d,.]*%?) and (\d[\d,.]*%?)/g,'$1–$2')
    // "From X to Y" marks a transition. Do not equate it with an interval.
    .replace(/(?<!\bfrom )(?<![\d.,])\b(\d[\d,]*(?:\.\d+)?%?) to (\d[\d,]*(?:\.\d+)?%?)/g,'$1–$2')
  // Two figures can share a unit but refer to different things, such as
  // labor costs and supply costs. Keep the modifier with its percentage.
  const repeated=new Set()
  const observed=new Set()
  if(grouped.includes('%'))for(const m of grouped.matchAll(measure)){
    if(observed.has(m[0]))repeated.add(m[0])
    observed.add(m[0])
  }
  for(const raw of clauses(grouped)){
    const frequency=raw.match(periods)?.map(period).join(' ')
    const clause=raw.replace(periods,' ')
    // A shared verb can apply to multiple outcomes within one sentence.
    // An independent predicate or a fresh nominal percentage starts a
    // separate outcome. A bare coordinated object can still share a verb.
    if(/^(?:(?:i |we )?(?:maintain(?:ed|ing)|improv(?:ed|ing)|preserv(?:ed|ing)|kept|sustain(?:ed|ing))\b|(?:an? )?\d+(?:\.\d+)?% [a-z-]+ (?:rate|score|ratio)\b)/.test(clause))result=-1
    const directions=results.filter(pattern=>pattern.test(clause))
    // In "increased savings", savings names the measure, not another action.
    if(directions.length===2&&directions.includes(results[3])&&/\bsavings\b/.test(clause)&&
      !/\bsav(?:ed|e|es|ing)\b/.test(clause))directions.splice(directions.indexOf(results[3]),1)
    // If multiple directions remain together, require the original wording.
    if(directions.length)result=directions.length===1?directions[0]:words(clause)
    const measures=[...clause.matchAll(measure)]
    const amounts=[...clause.matchAll(quantity),...clause.matchAll(spelledCount)]
    for(const match of amounts){
      const prefix=clause.slice(0,match.index)
      const bound=prefix.match(/\b(?:up to|at most|no more than|at least|no fewer than|no less than|(?:a )?(?:minimum|maximum) of|nearly|about|around|approximately|roughly|over|more than|less than|fewer than|under)\s*$|~\s*$/)?.[0]||''
      const tail=clause.slice(match.index+match[0].length)
      // "25% increase in revenue" and "increased revenue by 25%" express
      // the same relative change. Keep the metric separate from other nouns.
      const relative=/%$/.test(match[0])&&/^\s+(?:increase|decrease|drop|decline|rise|reduction) in\b/.test(tail)
      const unit=/^(?:\s*[-–—]\s*\d[\d,]*)?\s+(?:hours?|days?|weeks?|months?|years?|people|kilograms?|grams?|pounds?|kg|[kmg]bps)\b/.test(tail)
      const subject=(relative||unit)?measures.find(m=>m.index>match.index):
        measures.findLast(m=>m.index<match.index)||measures[0]
      const lower=tail.match(/^\s*[-–—]\s*(\d[\d,]*(?:\.\d+)?%?)/)?.[1]
      const upper=prefix.match(/(\d[\d,]*(?:\.\d+)?%?)\s*[-–—]\s*$/)?.[1]
      const limit=limitOf(bound)+(lower?' through '+lower:upper?' from '+upper:'')
      const relation=relative?'by':prefix.slice(0,prefix.length-bound.length).trim().match(/\b(?:by|to|from|at)$/)?.[0]
      // Retain the noun phrase even outside the fixed measure vocabulary.
      // Otherwise two same-direction changes could trade percentages.
      const bySubject=!subject&&/%$/.test(match[0])?prefix.match(/\b(?:lowered|lowering|reduced|reducing|raised|raising|increased|increasing|decreased|decreasing|improved|improving|cut|boosted|boosting) (?:the )?([a-z-]+(?: [a-z-]+){0,3}) by $/)?.[1]:undefined
      const outcome=relative&&!subject?tail.match(/^\s+\w+ in (?:the )?([a-z]+(?: [a-z]+)?)/)?.[1]:undefined
      // A dimensional label such as 3D cannot support a count of three.
      const amount=/^\d+$/.test(match[0])&&/^d\b/.test(tail)?match[0]+'d':match[0]
      let label=subject?.[0]??outcome??bySubject
      if(subject&&repeated.has(label)&&/%$/.test(amount)&&relation==='by'){
        const modifier=clause.slice(0,subject.index).trim().split(' ').at(-1)
        if(modifier&&/^[a-z-]+$/.test(modifier)&&!results.some(re=>re.test(modifier))&&
          !/^(?:the|a|our|my|their|its|improved|improving|maintained|maintaining)$/.test(modifier))
          label=modifier+' '+label
      }
      pairs.push({amount,subject:label,limit,relation,frequency,result})
    }
    // Store the outcome separately so omitting a figure is allowed. Any
    // retained figure still needs its original subject, limit and direction.
    if(result!==-1){
      for(const [subject] of measures)pairs.push({subject,result})
    }
    if(/[;.!?]$/.test(clause))result=-1
  }
  return pairs
}

// Treat "and no one else" as an exclusive audience only when the action,
// recipients and remaining passage are unchanged. Changing or adding a recipient
// must still trigger the original denial check.
function sameExclusiveAudience(source,draft){
  const text=sentence(source)
  const canonical=text.replace(/\b((?:with|to|among|for) (?:[a-z-]+ ){0,4}[a-z-]+) and no one else$/,'only $1')
  return text!==canonical&&canonical===sentence(draft).replace(/\b(?:exclusively|solely) (?=with |to |among |for )/,'only ')
}

// Normalize equivalent decision descriptions only inside denials. Keep the
// polarity and the action bound together, including any remaining modifiers.
function deniedScope(phrase,source){
  const normalized=normalize(phrase)
    // Preserve the denied action and its object across finite and gerund forms.
    .replace(/^(?:not|didn't|didn’t) (issue|approve|authorize|authorise|grant|sign|select|choose|assign|dispatch|deploy|impose|cast|set|enroll|schedule|discard|decide|clear|release|certify|review|validate|process|inspect|assess|execute|accept|reject|interview|sell|repair) /,
      (_,verb)=>'without '+(verb==='set'?'sett':verb.replace(/e$/,''))+'ing ')
    // In a denial, retain the object of the authority being disclaimed.
    // Do not equate requesting or receiving permission with granting it.
    .replace(/\b(?:granting|giving) (permission|access)\b/g,'granting $1')
    .replace(/\b(?:granting|giving) approval for\b/g,'approving')
    .replace(/\b(issuing|authorizing|approving|granting) any (?!(?:of|other|additional|more)\b)/g,'$1 ')
    .replace(/\b(?:granting|giving) authori[sz]ation for\b/g,'authorizing')
    .replace(/\b(?:granting|giving) ([a-z]+) approval\b/g,'approving $1')
    .replace(/\bhandling ([a-z]+) issuance\b/g,'issuing $1')
    .replace(/\b(approving|issuing) (reimbursements?|payments?|refunds?|permits?|licenses?|certificates?|vouchers?)\b/g,
      (_,action,object)=>action+' '+object.replace(/s$/,''))
    .replace(/\b(?:granting|giving) ([a-z]+) authori[sz]ation\b/g,'authorizing $1')
    .replace(/\bauthori[sz]ing (payments?|purchases?|refunds?|transfers?|expenses?)\b/g,
      (_,object)=>'authorizing '+object.replace(/s$/,''))
    .replace(/\bmaking ([a-z]+)ing decisions?\b/g,'deciding about $1ing')
    // Resolve a recipient only when the original identifies that group.
    // A different recipient or a more specific group changes the scope.
    .replace(/\bdeciding which ([a-z]+) to\b/g,(match,group)=>{
      const recipients=group==='applicants'?['applicants','applications','application']:[group]
      const context=words(source).trim().split(' ')
      return context.some((term,i)=>recipients.includes(term)&&
        /^(?:without|never|not|no)$/.test(context[i+1]))?'deciding whom to':match
    })
    .replace(/\bdeciding (?:whom|who) to ([a-z]+)\b/g,(_,verb)=>
      'deciding about '+verb.replace(/([^e])e$/,'$1')+'ing')
  return words(normalized)
}

export function claimIssue(part,draft,job,profile){
  if(!draft||!part?.text)return ''
  const before=words(part.text),issues=new Set()
  const seen=new Set()
  const original=metrics(part.text)
  const proposed=metrics(draft)
  for(const {amount,subject,limit,relation,frequency,result} of proposed){
    const index=original.findIndex(item=>item.amount===amount&&item.limit===limit&&item.subject===subject&&item.relation===relation&&item.frequency===frequency&&item.result===result)
    if(index<0)issues.add('number or metric “'+(amount??subject)+(frequency?' per '+frequency:'')+'”')
    else original.splice(index,1)
  }
  function check(label,pattern,source=before,target=draft){
    for(const match of target.matchAll(pattern)){
      const term=(match[1]||match[0]).replace(/[.]$/,'')
      if(source.includes(words(term))||seen.has(normalize(term)))continue
      issues.add(label+' “'+term+'”')
      for(const word of normalize(term).split(' '))seen.add(word)
    }
  }
  // A denial in a different clause cannot substantiate a positive claim.
  // Numeric ceilings are checked by metrics(). Don't treat "no more than 42"
  // as a denial, or discard any separate denial in the same passage.
  const denial=/\b(?:never|not|without|no(?! (?:more|fewer|less) than (?:[$£€] *)?\d)|cannot|lacked|lack of|[a-z]+n['’]t)\b[^.,;!?]*/g
  const denied=[...normalize(draft).matchAll(denial)].map(([phrase])=>deniedScope(phrase,part.text))
  for(const [phrase] of normalize(part.text).matchAll(denial)){
    if(/^no one else$/i.test(phrase)&&sameExclusiveAudience(part.text,draft))continue
    const scope=deniedScope(phrase,part.text)
    if(!denied.some(candidate=>candidate.includes(scope)))issues.add('a removed qualification or denial')
  }
  if(denial.test(normalize(part.text))){
    const remaining=new Map()
    for(const [term] of normalize(part.text).matchAll(technology))
      remaining.set(term,(remaining.get(term)||0)+1)
    for(const [term] of normalize(draft).matchAll(technology)){
      if(!remaining.get(term))issues.add('a repeated tool claim after a denial')
      else remaining.set(term,remaining.get(term)-1)
    }
  }
  if(proposed.length)check('metric',measure,words(countUnits(part.text)),countUnits(draft).replace(periods,' '))
  checkAttribution(part.text,draft,profile,issues)
  checkScope(part.text,draft,issues)
  const originalDirections=outcomeDirections(part.text)
  for(const [subject,directions] of outcomeDirections(draft)){
    const prior=originalDirections.get(subject)
    // Rewording "fewer" as a decline must still describe the same outcome.
    const newDecline=!prior&&directions.has(1)&&/\bfewer\s+(?!than\b)[a-z]/i.test(part.text)
    if(newDecline||(prior&&[...directions].some(d=>!prior.has(d))))
      issues.add('a changed result for “'+subject+'”')
  }
  if(results.some(pattern=>pattern.test(draft)&&!pattern.test(part.text)))issues.add('a changed result')
  if(contribution.test(part.text)&&!contribution.test(draft)&&
    (draft.match(ownership)||/\b(?:used|using|implemented|built)\b/i.test(draft)||results.some(pattern=>pattern.test(draft))))
    issues.add('a change from supporting work to claiming the result')
  if(contribution.test(part.text)&&responsibility.test(roleText(draft))){
    const owned=ownedActivities(part.text)
    for(const activity of ownedActivities(draft)){
      if(!owned.has(activity))issues.add('a change in responsibility for “'+activity+'”')
    }
  }
  if(automation.test(draft)&&!automation.test(part.text))issues.add('an unsupported automation claim')
  if(reassigned(part,draft,job,profile))issues.add('an activity attributed to a different employer')
  if(academic.test(part.text)&&(!academic.test(draft)||(employment.test(draft)&&!employment.test(part.text))))
    issues.add('a change in coursework or employment scope')
  if(isSimulation(part.text)&&(!isSimulation(draft)||(employment.test(draft)&&!employment.test(part.text))))
    issues.add('a change from training or simulation to real work')
  check('tool',technology)
  // Include physical instruments, software and coordinated additions.
  // Stop modifiers at conjunctions so a documented first tool cannot
  // conceal another one, and avoid idioms such as "at scale".
  check('tool',/\b(?:with|using|used|via|through|on|in|and|plus|alongside)\s+(?:(?:a|an|the|our)\s+)?((?:(?!(?:and|or|with|using|in|on|plus|alongside)\b)(?:[a-z-]+|[23]d)\s+){0,3}?(?:(?<!large )(?<!small )(?<!global )scales?|readers?|printers?|laminators?|mou?lds?|(?:hand|manual|hydraulic|printing) press(?:es)?|sensors?|thermometers?|detectors?|monitoring stations?|cameras?|tablets?|apps?|(?:booking|tracking|scheduling|inventory|management|reporting|online|digital|electronic|captioning|transcription|timing|measurement) systems?))\b/gi)
  check('tool',/\b(?:with|using|used|via|through|on|and|plus|alongside)\s+(?:(?:a|an|the|our)\s+)?((?:[a-z-]+\s+){0,3}?(?:platforms?|software|tools?|databases?|spreadsheets?|dashboards?|suites?|engines?|portals?|gateways?|scanners?|consoles?|(?:internal |proprietary |point[- ]of[- ]sale )systems?))\b/gi)
  // Check named measurement equipment separately, including an additional
  // instrument following an already supported one.
  check('tool',/\b(?:with|using|used|via|and|plus|alongside)\s+(?:(?:a|an|the|our)\s+)?((?:(?!(?:and|or|with|using|plus|alongside)\b)[a-z-]+\s+){0,2}?(?:multimeters?|(?:distance|light|sound|laser|flow|power|moisture) meters?|rangefinders?|gauges?|microscopes?|(?:digital|electronic|mechanical|handheld|tally) counters?|call?ipers?|drones?|yardsticks?|(?:circuit|voltage|electrical|continuity|cable|battery) testers?))\b/gi)
  // A second design tool can follow a physical one. A generic application
  // or a job application on its own is not evidence of software use.
  check('tool',/\b(?:with|and|plus|alongside)\s+(?:(?:a|an|the|our)\s+)?((?:drafting|drawing|mapping|design|modeling|modelling|editing|scheduling|accounting) applications?)\b/gi)
  // Instrumental wording distinguishes software from a job application.
  check('tool',/\b(?:using|used|via|through)\s+(?:(?:a|an|the|our)\s+)?((?:[a-z-]+\s+){1,3}?(?:applications?|apps?))\b/gi)
  check('credential',credential)
  check('ownership',ownership,words(roleText(part.text)),roleText(draft))
  check('employer',employer)
  check('name or abbreviation',names)
  if(!issues.size||supported(part,draft,job,profile))return ''
  return 'Check evidence for '+[...issues].join(', ')+'. The original passage and matching profile evidence do not confirm this revision. Correct the text or remove the unsupported claim before using it.'
}
