import {mkdirSync,writeFileSync,existsSync,readFileSync,unlinkSync} from 'node:fs'
mkdirSync('pages',{recursive:true})
try {
 writeFileSync('pages/index.tsx',"export {default} from '../Dashboard'\n",{flag:'wx'})
} catch(e) { if(e.code!=='EEXIST') throw e }
mkdirSync('pages/api',{recursive:true})
writeFileSync('pages/api/study.ts',"export {default} from '../../activity-links.mjs'\n")
// Vercel preview deployments only. Synthetic data, no credentials or workspace access.
const sample='pages/activity-sample.tsx'
const source="export {default} from '../ActivitySample'\n"
if(process.env.VERCEL_ENV==='preview'){
 writeFileSync(sample,source)
}else if(existsSync(sample)&&readFileSync(sample,'utf8')===source)unlinkSync(sample)

writeFileSync('pages/api/check-form.ts',"export {default} from '../../check-form.mjs'\nexport const config={api:{bodyParser:{sizeLimit:'4kb'}},maxDuration:60}\n")

// Preview-only diagnostic. No database access or applicants. Only two public
// forms, inspected read-only during build. No new API routes.
if(process.env.VERCEL_ENV==='preview'){
 const {inspectDirect}=await import('./employer-browser.mjs')
 const out=[]
 for(const [company,title,slug,id] of [['Cardata','Product Manager (Payments)','cardata','4520294009'],['Form Health','Senior Data Analyst','formhealth','5494617008'],['Figma','Product Manager, Billing','figma','6266479004'],["Center for Elders' Independence",'Business Intelligence Analyst','centerforeldersindependence','4418557009'],['Engine','Senior Product Manager, Payments','engine','8230056003'],['Rectangle Health','Power BI Developer','rectanglehealth','5478680008']]){
   const info=await inspectDirect({provider:'greenhouse',url:'https://job-boards.greenhouse.io/'+slug+'/jobs/'+id},{company,title})
   out.push({reason:info.reason||'checked',items:info.questions?.map(q=>[q.kind,q.choices.length,q.blocked]),stats:globalThis.checkStats})
 }
 mkdirSync('public',{recursive:true})
 writeFileSync('public/question-check.txt',JSON.stringify(out))
}
