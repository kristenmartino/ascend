'use strict'
// This port serves one blank shell. Only the signed-in applicant's ephemeral
// viewer can request a frame. No cookies, redirects, CORS, URL grants or logs.
const {createServer}=require('node:http')
const {readFile}=require('node:fs/promises')
const {randomBytes,createHash}=require('node:crypto')
const parent='https://ascend.kristenmartino.ai'
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const fresh=()=>randomBytes(32).toString('hex')
const digest=s=>createHash('sha256').update(s).digest('hex')

async function viewerPort({origin,display,onJoin,readGrant=()=>readFile('viewer-grant.json','utf8'),time=Date.now}){
  const shell=await readFile(__dirname+'/viewer.html','utf8')
  let session=null,busy=false,closed=false
  const redeemed=new Set()
  const valid=s=>!closed&&!!s&&s===session&&time()>=s.at&&time()<s.until&&performance.now()<s.deadline
  async function join(ticket){
    if(!hex(ticket)||closed||redeemed.size>=150)throw Error()
    const hash=digest(ticket)
    const record=await readGrant()
    if(record.length>180)throw Error()
    const {digest:expected,until}=JSON.parse(record)
    const at=time()
    if(closed||!Number.isSafeInteger(until)||until<=at||until-at>25000||
       !hex(expected)||hash!==expected||redeemed.has(hash))throw Error()
    redeemed.add(hash)
    session={token:fresh(),at,until,deadline:performance.now()+until-at,last:null}
    const joined=session
    // Keep the lease stable across frames and revoke it on ticket rotation.
    joined.valid=()=>valid(joined)
    onJoin?.(joined.valid)
    return {token:session.token,remaining:until-at}
  }
  async function render(token,cmd){
    const s=session
    if(!valid(s)||!hex(token)||s.token!==token||busy)throw Error()
    const keys=Object.keys(cmd).sort().join()
    if(cmd.type==='read'){
      if(keys!=='type')throw Error()
    }else{
      if(!hex(cmd.frame)||cmd.frame!==s.last)throw Error()
      if(cmd.type==='scroll'){
        if(keys!=='direction,frame,type'||!['up','down'].includes(cmd.direction))throw Error()
      }else if(cmd.type==='point'){
        if(keys!=='frame,type,x,y'||!Number.isInteger(cmd.x)||cmd.x<0||cmd.x>=960||
           !Number.isInteger(cmd.y)||cmd.y<0||cmd.y>=600)throw Error()
      }else throw Error()
    }
    s.last=null
    busy=true
    try{
      const frame=fresh()
      const view=await display(cmd,s.valid,frame)
      if(!valid(s)||typeof view?.image!=='string'||view.image.length>350000||
         !/^\/9j\/[A-Za-z0-9+/]+=*$/.test(view.image)||typeof view.attention!=='boolean')throw Error()
      s.last=frame
      return {frame,image:view.image,attention:view.attention}
    }finally{busy=false}
  }
  const server=createServer({maxHeaderSize:4096,requestTimeout:4500,headersTimeout:3500},async(req,res)=>{
    const nonce=fresh()
    res.setHeader('Cache-Control','private, no-store, max-age=0')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=()')
    res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors "+parent+"; base-uri 'none'; form-action 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src data:")
    function deny(){res.writeHead(403);res.end()}
    try{
      if(closed)return deny()
      if(req.url==='/'&&req.method==='GET'){
        res.setHeader('Content-Type','text/html; charset=utf-8')
        return res.end(shell.replaceAll('__NONCE__',nonce))
      }
      if(req.method!=='POST'||!['/join','/view'].includes(req.url)||req.headers.origin!==origin||
         req.headers['sec-fetch-site']!=='same-origin'||req.headers['content-type']!=='application/json'||
         !/^[1-9][0-9]{0,2}$/.test(req.headers['content-length']||''))return deny()
      let body=''
      for await(const part of req){body+=part;if(body.length>512)return deny()}
      const command=JSON.parse(body)
      const key=req.headers['x-ascend-view']
      const reply=req.url==='/join'&&command?.type==='join'&&Object.keys(command).length===1
        ?await join(key):await render(key,command)
      res.setHeader('Content-Type','application/json')
      res.end(JSON.stringify(reply))
    }catch{deny()}
  })
  server.setTimeout(6500,s=>s.destroy())
  server.maxConnections=32
  return {server,close(){closed=true;session=null;server.close();server.closeAllConnections()}}
}
module.exports={viewerPort}
