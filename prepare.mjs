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

// Only manual tracking builds offer the optional local reader.
await import('./workday/package-reader.mjs')
