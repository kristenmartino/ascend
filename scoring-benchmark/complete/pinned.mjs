// Read only this audited blob from the local object database. Never fetch on replay.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'

export const revision='5c2ce63754ab63bf5c8eed47a94a63981d5ecc64'
export const sha256=data=>createHash('sha256').update(data).digest('hex')
export async function calculator() {
  const blob=execFileSync('git',['--no-lazy-fetch','show',revision+':scoring/track-score.mjs'],{
    cwd:fileURLToPath(new URL('.',import.meta.url)),stdio:['ignore','pipe','inherit']
  })
  if (sha256(blob)!=='123ed9af04a7d8b36c093bafaa9c240ab51969f45dd08147ed3712e4a08a925f')
    throw Error('Unexpected #70 blob')
  return import('data:text/javascript;base64,'+blob.toString('base64'))
}
