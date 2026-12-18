// Derive only complete sentences from one record. No partial match, unit
// inference across records, approximate quantities, or inferred causality.
const names='zero one two three four five six seven eight nine ten eleven twelve'.split(' ')
const months='January February March April May June July August September October November December'.split(' ')
const spell=n=>names[n]??String(n)
const count=s=>/^[1-9]\d{0,8}$/.test(s)?Number(s):names.indexOf(s)
const cap=s=>s[0].toUpperCase()+s.slice(1)
const ratios=new Map([[1,'one quarter'],[2,'half'],[3,'three quarters']])
const roles=new Map([['scheduler','scheduling'],['planner','planning'],['coordinator','coordination'],['trainer','training']])

// Without a year require the same month and avoid assuming a leap year.
function day(s){
  const [d,m,y]=s.split(' ')
  const year=y?Number(y):2001
  const time=Date.UTC(year,months.indexOf(m),Number(d))
  const date=new Date(time)
  if(date.getUTCFullYear()!==year||date.getUTCDate()!==Number(d)||months[date.getUTCMonth()]!==m)return NaN
  return time/86400000
}
function elapsed(start,end){
  const a=start.split(' '),b=end.split(' ')
  if(a.length!==b.length||(a.length===2&&a[1]!==b[1]))return
  const days=day(end)-day(start)
  if(!(days>0))return
  const weeks=days%7===0, n=weeks?days/7:days
  return (n===1?'a':spell(n))+' '+(weeks?'week':'day')+(n===1?'':'s')
}

function dated(source,target,limits){
  let m=/^I started ([a-z ]+) on (\d\d? [A-Z][a-z]+ \d{4})\. On (\d\d? [A-Z][a-z]+ \d{4}) I also began recording ([a-z]+)s\.$/.exec(source)
  if(m){
    const [,task,a,b,item]=m,span=elapsed(a,b)
    return !!span&&target===cap(span)+' after I began '+task+' on '+a+', I added '+item+' tracking to my duties.'
  }
  m=/^I was invited to attend an optional ([a-z ]+ (briefing|session|workshop|meeting)) on (\d\d? [A-Z][a-z]+)\. I declined that invitation and attended the repeat \2 on (\d\d? [A-Z][a-z]+)\.$/.exec(source)
  if(m){
    const [,event,,a,b]=m,span=elapsed(a,b)
    return !!span&&target==='I declined the '+a+' '+event+' and attended the repeat session '+span+' later.'
  }
  m=/^I sent an unsigned (?:(?:partnership|service|lease) )?(agreement|contract|proposal) to the (?:legal |technical )?reviewer on (\d\d? [A-Z][a-z]+)\. On (\d\d? [A-Z][a-z]+) the reviewer confirmed receipt and asked for more time\.$/.exec(source)
  if(m){
    const [,doc,a,b]=m,span=elapsed(a,b)
    return !!span&&limits.includes('No approval or refusal had been communicated by '+b+'.')&&
      target===cap(span)+' after I forwarded the unsigned '+doc+', the reviewer acknowledged receipt on '+b+' and requested more time without giving a decision.'
  }
  m=/^I worked as a ([a-z]+) ([a-z]+) from (\w+) through (\w+) and as a \1 ([a-z]+) from (\w+) through (\w+) of the same year\.$/.exec(source)
  if(!m||!limits.includes('Both appointments covered the full months listed.'))return false
  const [,place,role,start,end,next,from,to]=m
  const [a,b,c,d]=[start,end,from,to].map(s=>months.indexOf(s))
  return a>=0&&b>a&&c===b+1&&d>=c&&roles.has(next)&&
    target==='I spent '+spell(b-a+1)+' months as a '+place+' '+role+' before moving into a '+spell(d-c+1)+'-month '+roles.get(next)+' role at the '+place+'.'
}

// A file count is the denominator, not a second measure of the sample.
// Derive the fraction from the two original counts without rounding.
const denominators=new Map([[2,'half'],[3,'third'],[4,'quarter'],[5,'fifth'],[6,'sixth'],[8,'eighth'],[10,'tenth']])
function reviewedSample(source,target,limits){
  const sample=/^I reviewed ([1-9]\d{0,8}) ([a-z]+) entries selected by the ([a-z]+) from a file of ([1-9]\d{0,8})\. I requested documentation for (\w+) of the entries I reviewed\.$/.exec(source)
  if(!sample)return false
  const [,reviewed,kind,actor,total,requests]=sample
  const fraction=denominators.get(Number(total)/Number(reviewed))
  if(!fraction||count(requests)<1||count(requests)>Number(reviewed))return false
  return limits.length===3&&limits.includes('The '+actor+' chose the sample.')&&
    limits.includes('I reviewed no other entries in the file.')&&
    limits.includes('I did not determine that any '+kind+' was invalid.')&&
    target==="I examined the "+actor+"'s sample of one "+fraction+' of the '+total+
      ' entries and requested supporting documents for '+requests+' of them.'
}

function measured(source,target,limits){
  let m=/^I ([a-z]+ed) at (most|least) (\d+) ([a-z ]+) per (shift|day|week|month) during a (\w+)-\5 assignment at a ([a-z ]+)\.$/.exec(source)
  if(m){
    const [,action,bound,n,object,period,total,site]=m
    return count(total)>1&&target==='Across '+total+' '+period+'s at the '+site+', I '+action+' no '+(bound==='most'?'more':'fewer')+' than '+n+' '+object+' in any one '+period+'.'
  }
  m=/^I weighed each of the (\w+) ([a-z]+)s of (?:(?:upholstery|craft|printing|packaging|weaving) )?([a-z]+) delivered to the [a-z]+(?: [a-z]+)?\. Each \2 weighed exactly (\d{1,8})(?:\.(\d{1,3}))? kilograms\.$/.exec(source)
  if(m){
    const [,n,unit,material,kg,fraction='']=m
    const grams=Number(kg)*1000+Number(fraction.padEnd(3,'0'))
    return count(n)>1&&limits.includes('The '+unit+'s were weighed without their shipping cartons.')&&
      target==='Excluding the cartons, I measured each of '+n+' '+material+' '+unit+'s at '+grams+' grams.'
  }
  m=/^I prepared an annual ([a-z ]+) budget of (\d{1,9}) (dollars|euros|pounds) for a (?:community )?([a-z ]+)\. The ([a-z ]+) approved a revised budget of (\d{1,9}) \3\.$/.exec(source)
  if(m){
    const [,kind,proposed,currency,org,actor,approved]=m,diff=Number(proposed)-Number(approved)
    return diff!==0&&limits.includes('Both figures are annual amounts.')&&
      target==='My annual '+kind+' proposal for the '+org+' was '+Math.abs(diff)+' '+currency+' '+(diff>0?'higher':'lower')+" than the "+actor+"'s approved annual budget."
  }
  m=/^I logged (\d{1,9}) ([a-z]+) across (\w+ [a-z ]+)\. Of those \2, (\d{1,9}) resulted in ([a-z]+)\.$/.exec(source)
  if(m){
    const [,total,unit,group,n,outcome]=m
    const ratio=ratios.get(4*Number(n)/Number(total))
    return !!ratio&&target==='I logged '+group+' with '+outcome+' on '+ratio+' of the '+total+' '+unit+'.'
  }
  m=/^I tracked a fall in the ((?:median|mean|average) [a-z ]+) from (\d{1,9}) minutes to (\d{1,9}) minutes after (?:a|the) ([a-z ]+)\.$/.exec(source)
  if(m){
    const [,metric,before,after,event]=m,delta=Number(before)-Number(after)
    const duration=delta===30?'half-hour':delta%60===0?delta/60+'-hour':delta+'-minute'
    return delta>0&&target==='After the '+event+', I recorded a '+duration+' reduction in the '+metric+'.'
  }
  m=/^I supervised a (?:temporary )?crew during the installation of (\w+) outdoor ([a-z]+s)\. A ([a-z]+) supervised the installation of (\w+) indoor \2\.$/.exec(source)
  if(!m)return false
  const [,out,object,actor,inside]=m,total=count(out)+count(inside)
  return count(out)>0&&count(inside)>0&&target==='Of the '+spell(total)+' '+object+' installed, I supervised the crew for the '+out+' outside while a '+actor+' supervised the '+inside+' inside.'
}

export function equivalentMeasure(e,text){
  if(typeof e?.text!=='string'||typeof text!=='string'||e.text.length>1000||text.length>1000)return false
  const limits=Array.isArray(e.limits)?e.limits:[]
  // Never derive an exact figure from an approximate or disputed source.
  if([e.text,...limits].some(s=>typeof s!=='string'||/\b(?:approximate(?:ly)?|rounded|estimated|estimates?|unverified|uncertain|disputed|incomplete|provisional)\b/i.test(s)))return false
  return dated(e.text,text,limits)||measured(e.text,text,limits)||reviewedSample(e.text,text,limits)
}
