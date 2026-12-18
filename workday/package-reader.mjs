import {mkdirSync,readFileSync,writeFileSync,existsSync,unlinkSync} from 'node:fs'
import {zipSync} from 'fflate'

const output='public/ascend-workday-reader.zip'
if (process.env.NEXT_PUBLIC_ASCEND_WORKDAY_MANUAL==='1') {
  const files=['manifest.json','popup.html','popup.mjs','visible.mjs','parse.mjs']
  const contents=Object.fromEntries(files.map(file=>[file,readFileSync(new URL('./reader/'+file,import.meta.url))]))
  mkdirSync('public',{recursive:true})
  writeFileSync(output,zipSync(contents,{mtime:new Date(2026,0,1)}))
} else if (existsSync(output)) {
  unlinkSync(output)
}
