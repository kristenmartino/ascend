// Pure, browser-side retrieval. Learn term weights from the private evidence
// corpus and match a job to labelled examples, then diversify by employment.
const stop = new Set('for and the your our this that with have are from into how over more work use using job all who can developer senior lead role manager team data-driven required preferred source summary analyst'.split(' '))
const normalize=t=>String(t??'').toLowerCase().replace(/business intelligence/g,'bi').replace(/power[ -]?bi\b/g,'powerbi').replace(/\b(senior|sr)\b\.?/g,'senior').replace(/\bsalesforce.com/g,'salesforce').replace(/\bpayment(s)?\b/g,'payment').replace(/\bgenai\b/g,'generative ai').replace(/[^a-z0-9]+/g,' ').trim()
function terms(text){
  const words=normalize(text).split(' ').filter(w=>w.length>=2 && !stop.has(w)).map(w=>w.length>4?w.replace(/s$/,''):w)
  return [...new Set([...words,...words.slice(1).map((w,i)=>words[i]+' '+w)])]
}
function ranker(docs){
  const freq=new Map()
  for(const d of docs)for(const w of terms(d))freq.set(w,(freq.get(w)||0)+1)
  const weight=w=>Math.log(1+(docs.length+1)/((freq.get(w)||0)+1))*(w.includes(' ')?1.7:1)
  return (query)=>{
    const q=new Set(terms(query))
    return d=>{
      const words=terms(d)
      return words.reduce((s,w)=>s+(q.has(w)?weight(w):0),0)/Math.sqrt(6+words.length)
    }
  }
}

export {normalize,terms,ranker}
