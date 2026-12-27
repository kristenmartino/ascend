import {createHash} from 'node:crypto'

// Call only after Auth has validated this exact bearer and returned the current
// member. The session identifier narrows the scope. It cannot grant access.
export function sessionForBrowser(project,owner,auth,now=Date.now()){
  const parts=typeof auth==='string'&&/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth)&&auth.split('.')
  if(!parts||!project||!owner)throw Error('Session unavailable')
  const claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'))
  if(claims.sub!==owner||claims.role!=='authenticated'||claims.iss!==project+'/auth/v1'||
    !Number.isSafeInteger(claims.exp)||claims.exp*1000<=now||
    typeof claims.session_id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(claims.session_id))
    throw Error('Session unavailable')
  return createHash('sha256').update(JSON.stringify(['ascend.browser.owner.v1',project,owner,claims.session_id])).digest('hex')
}
