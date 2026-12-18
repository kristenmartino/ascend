// Derive bounded statements from one approved item and its own limits.
// A limit on what is known is never converted into a denial.
function pairedLimits(limits,line){
  const parts=line.split(', and ')
  if(parts.length!==2)return false
  const [a,b]=parts.map(x=>x.replace(/^the /,'The ').replace(/^no /,'No ').replace(/\.$/,''))
  const exact=s=>limits.includes(s+'.')
  if(exact(a)&&exact(b)&&/^The [a-z]+ /.test(a)&&/^I had no [a-z ]+ during the [a-z]+$/.test(b))return true
  const postponed=/^The ([a-z]+) postponed its decision$/.exec(a)
  return !!postponed&&exact('The '+postponed[1]+' deferred the decision')&&
    b==='No funds were awarded while I was involved'&&exact('No money was awarded during my involvement')
}

function exclusions(source,limits,line){
  // Two denials are required. “I did not select” does not on its own
  // establish a second exclusion or establish who selected the values.
  const pair=/^I neither chose the ([a-z]+) nor created the ([a-z]+)\.$/.exec(line)
  if(pair&&limits.includes('I did not create the '+pair[2]+'.')){
    const object=pair[1]
    if(limits.includes('I did not select the '+object+'.'))return true
    return object.endsWith('s')&&source.startsWith('I entered '+object.slice(0,-1)+' changes ')&&
      limits.includes('I did not select the new '+object+'.')
  }
  const rated=/^I rated (\d+) ([a-z]+) ([a-z]+), not the ([a-z]+), and the ([a-z]+) did not tell me its ([a-z ]+)\.$/.exec(line)
  if(rated){
    const [,n,kind,items,excluded,actor,decision]=rated
    return source.includes(' and rated the '+kind+' '+items+' against ')&&
      limits.includes('I rated '+n+' '+items+'.')&&limits.includes('I did not score the '+excluded+'.')&&
      limits.some(s=>s==='The '+actor+' did not disclose its '+decision+' to me.'||
        s==='The selection '+actor+' did not disclose its '+decision+' to me.')
  }
  return false
}

function observations(source,limits,line){
  // Completeness of the records checked does not vouch for their accuracy.
  const fields=/^I found an? ([a-z]+) entry on every ([a-z]+) ([a-z]+) I handled, but I did not independently verify the ([a-z]+)\.$/.exec(line)
  if(fields){
    const [,field,kind,record,values]=fields
    return field+'s'===values&&source.endsWith(' and noted the '+field+' stated on each '+kind+' '+record+'.')&&
      limits.includes('I identified no missing '+field+' entries in the '+record+'s I handled.')&&
      limits.includes('I did not independently verify the stated '+values+'.')
  }
  // The comparison can only describe the measured interval and locations.
  const comparison=/^I compared the ([a-z]+) ([a-z]+) against ([a-z]+) readings at ([a-z0-9 -]+) during ([a-z]+) hours\.$/.exec(source)
  if(comparison&&limits.includes('I found no discrepancies in the readings I compared.')){
    const [,,items,,places,interval]=comparison
    return line==='I found no discrepancies between the '+items+' and the '+interval+' readings I compared at '+places+'.'
  }
  return false
}

function partition(source,line){
  const full=/^I ([a-z]+ed) every ([a-z]+) ([a-z]+) conducted in the ([a-z]+ [a-z]+) during ([A-Z][a-z]+)\. I also \1 some but not all \5 \3s from the ([a-z]+ [a-z]+)\.$/.exec(source)
  if(!full)return false
  const [,action,type,item,all,month,subset]=full
  return all!==subset&&line==="I "+action+" all of the "+all+"'s "+month+" "+type+" "+item+"s and only a subset of the "+subset+"'s "+month+" "+item+"s."
}

export function equivalentQualification({text,limits=[]},line){
  return pairedLimits(limits,line)||exclusions(text,limits,line)||observations(text,limits,line)||partition(text,line)
}

// “Neither” is a statement about exactly two groups. The third group and
// the observation period must stay explicit, along with the single outlier.
export function equivalentObservation({text,limits=[]},line){
  const parts=/^I compared ([a-z]+) levels in three ([a-z]+) ([a-z]+)s on (weekday|weekend)s\. I found no readings above the ([a-z]+)'s (target|limit) in the two (smaller|larger) \3s\. The (largest|smallest) \3 had one reading above it\.$/.exec(text)
  if(!parts)return false
  const [,,kind,unit,period,owner,threshold,pair,other]=parts
  return (pair==='smaller'?other==='largest':other==='smallest')&&limits.includes('Only '+period+' readings were assessed.')&&
    line==='In my '+period+' checks, neither '+pair+' '+kind+' '+unit+' exceeded the '+owner+"'s "+threshold+', and the '+other+' exceeded it once.'
}

export function placementDuration({text},line){
  const m=/^I (compiled|wrote|prepared) a (daily|weekly|monthly) ([a-z]+) of ([a-z ]+) during an? ([a-z0-9]+)-(week|month|year) (placement|assignment|internship) and sent it to an? ([a-z]+)\.$/.exec(text)
  return !!m&&/^(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[2-9]|[1-9]\d+)$/.test(m[5])&&
    !/\b(?:unpublished|sample|fictional|proposed|practice|simulated|mock|training|test|draft)\b/.test(m[4])&&
    line==='I '+m[1]+' a '+m[2]+' '+m[3]+' for '+m[5]+' '+m[6]+'s.'
}
