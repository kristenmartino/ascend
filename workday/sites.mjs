// Public recruiting destinations only. No account, application or candidate IDs.
// A listing on a job board supplies no portal authority. Each entry pins the
// complete Workday host and site path. A plain home link is permitted only
// where the employer also uses general Candidate Home confirmations.
const sites = new Map()
function add(company, site, {careers='',general=false}={}) {
  sites.set(company.toLowerCase(),{site,careers,general})
}
add('2020 Companies','2020companies.wd1.myworkdayjobs.com/External_Careers')
add('Asurion','asurion.wd5.myworkdayjobs.com/AsurionCareers_US',{careers:'careers.asurion.com'})
add('Blackbaud','blackbaud.wd1.myworkdayjobs.com/ExternalCareers')
add('Chewy','wd5.myworkdaysite.com/recruiting/chewy/External')
add('EverCommerce','evercommerce.wd1.myworkdayjobs.com/EverCommerce_Careers')
add('GE Aerospace','geaerospace.wd5.myworkdayjobs.com/GE_ExternalSite')
add('Humana','humana.wd5.myworkdayjobs.com/Humana_External_Career_Site',{careers:'careers.humana.com'})
add('ICF','icf.wd5.myworkdayjobs.com/ICFExternal_Career_Site',{careers:'careers.icf.com'})
add('Sysco','wd5.myworkdaysite.com/recruiting/sysco/syscocareers')
add('The Cigna Group','cigna.wd5.myworkdayjobs.com/cignacareers')

const general={general:true}
const centeneSite='centene.wd5.myworkdayjobs.com/Centene_External'
for (const name of ['Centene','Centene / WellCare of Kentucky'])
  add(name,centeneSite,{general:true,careers:'jobs.centene.com'})
add('Allstate','allstate.wd5.myworkdayjobs.com/allstate_careers',general)
add('AMN Healthcare','amn.wd1.myworkdayjobs.com/AMN_Careers',general)
add('Ancestry','ancestry.wd501.myworkdayjobs.com/Careers',general)
add('Aristocrat','aristocrat.wd3.myworkdayjobs.com/AristocratExternalCareersSite',general)
add('CVS Health','cvshealth.wd1.myworkdayjobs.com/CVS_Health_Careers',general)
add('Daikin Applied','daikinapplied.wd1.myworkdayjobs.com/Daikin-Careers',general)
add('Fidelity','wd1.myworkdaysite.com/recruiting/fmr/targeted',general)
add('FINRA','finra.wd1.myworkdayjobs.com/FINRA',general)
add('GDIT','gdit.wd5.myworkdayjobs.com/External_Career_Site',general)
add('Henry Schein','henryschein.wd1.myworkdayjobs.com/External_Careers',general)
add('NatWest Group','rbs.wd3.myworkdayjobs.com/RBS',general)
add('Perseus Group','talentmanagementsolution.wd3.myworkdayjobs.com/perseus-careers',general)
add('PwC','pwc.wd3.myworkdayjobs.com/US_Experienced_Careers',general)
add('R1 RCM','r1rcm.wd1.myworkdayjobs.com/R1RCM',general)
add('RGA','rgare.wd1.myworkdayjobs.com/Careers',general)
add('Robert Half','roberthalf.wd1.myworkdayjobs.com/RobertHalfCareers',general)
add('SoftPro','fntg.wd5.myworkdayjobs.com/SoftPro-Careers',general)
add('TaskUs','taskus.wd1.myworkdayjobs.com/Careers',general)
add('Thermo Fisher Scientific','thermofisher.wd5.myworkdayjobs.com/ThermoFisherCareers',general)
add('Wolters Kluwer','wk.wd3.myworkdayjobs.com/External',general)

const boards=new Set(['linkedin.com','www.linkedin.com','simplyhired.com','www.simplyhired.com'])
export function listingSite(row) {
  const entry=sites.get(row.company.trim().toLowerCase())
  if (!entry || !row.url) return null
  let url
  try { url=new URL(row.url) } catch { return null }
  if(url.protocol!=='https:' || url.port || url.username || url.password) return null
  if(!boards.has(url.hostname) && url.hostname!==entry.careers) return null
  if (entry.site===centeneSite) {
    if (url.hostname!==entry.careers) return {...entry,portalName:'Centene'}
    const match=/^https:\/\/jobs\.centene\.com\/us\/en\/jobs\/(\d{7})\/[a-z0-9-]+\/?(?:\?[^#\s]*)?$/i.exec(row.url)
    return match ? {...entry,portalName:'Centene',requisition:match[1]} : null
  }
  return entry
}
export function listedPortal({host,site}){
  return [...sites.values()].some(entry=>entry.site===host+'/'+site)
}
