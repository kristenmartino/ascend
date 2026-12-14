import {mkdirSync,writeFileSync} from 'node:fs'
mkdirSync('pages',{recursive:true})
try {
 writeFileSync('pages/index.tsx',"export {default} from '../Dashboard'\n",{flag:'wx'})
} catch(e) { if(e.code!=='EEXIST') throw e }
