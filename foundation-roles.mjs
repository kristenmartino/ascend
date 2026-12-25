export const clean=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const groups=[
  ['AI Solutions Architect','RF-SOLUTIONS-ENG',/\bai solutions? (?:architect|engineer)\b/],
  ['Solutions Architect / Engineer','RF-SOLUTIONS-ENG',/\bsolutions? (?:architect|engineer)\b/],
  ['AI Technical Product Manager','RF-AI-PM',/\bai(?: native)? (?:senior )?technical product manager\b/],
  ['AI Product Manager','RF-AI-PM',/\b(?:ai|machine learning|generative ai|ml) (?:platform )?product (?:manager|owner|lead)\b/],
  ['Data Product Analyst','RF-SR-DATA-ANALYST',/\b(?:data )?product (?:data )?analyst\b/],
  ['Data Product Manager','RF-TECH-PM',/\b(?:data|analytics) (?:platform )?product (?:owner|manager|lead)\b/],
  ['Product Manager / Business Analyst','RF-TECH-PM',/\bproduct manager (?:and )?business analyst\b/],
  ['Product Manager / Product Owner','RF-TECH-PM',/\bproduct (?:manager|owner|lead|management)\b/],
  ['Project Manager / Delivery Lead','RF-TPM',/\b(?:(?:project|program|delivery) manager|delivery lead)\b/],
  ['BI Analyst','RF-SR-DATA-ANALYST',/\b(?:business intelligence|bi) (?:analyst|developer|professional)\b/],
  ['Data Analyst','RF-SR-DATA-ANALYST',/\b(?:data|reporting|analytics) analyst\b/],
  ['Business Systems Analyst','RF-BSA',/\bbusiness systems? analyst\b/],
  ['Business Analyst','RF-SR-BA',/\bbusiness analyst\b/]
]
export function classify(p,heading,hint=''){
  for(const raw of [heading,hint]){
    const line=clean(raw.replace(/([a-z])([A-Z])/g,'$1 $2'))
    if(!line)continue
    const group=groups.find(([,id,re])=>re.test(line)&&p.roles.some(x=>x.id===id))
    if(group)return {label:group[0],family:group[1]}
    const sorted=p.roles.flatMap(r=>[r.name,...r.targets,...r.keywords].map(clean)
      .filter(t=>t.length>=4&&(' '+line+' ').includes(' '+t+' ')).map(t=>({r,t})))
      .sort((a,b)=>b.t.length-a.t.length)
    if(sorted.length)return {label:sorted[0].r.name,family:sorted[0].r.id}
  }
}
