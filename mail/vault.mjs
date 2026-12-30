import postgres from 'postgres'
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {ca} from '../journal-connection.mjs'
import {requireThat as need} from '../review/material.mjs'

export function envelope({owner,tenant,clientId,mailbox,key}){
  const secret=Buffer.from(key,'base64url')
  need(secret.length===32,'storage')
  const aad=Buffer.from(JSON.stringify(['ascend.mail.1',owner,tenant,clientId,mailbox]))
  return {
    seal(record){
      const iv=randomBytes(12)
      const cipher=createCipheriv('aes-256-gcm',secret,iv).setAAD(aad)
      const bytes=Buffer.concat([cipher.update(JSON.stringify(record),'utf8'),cipher.final()])
      return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64url')
    },
    open(value){
      const raw=Buffer.from(value,'base64url')
      const cipher=createDecipheriv('aes-256-gcm',secret,raw.subarray(0,12)).setAAD(aad)
      cipher.setAuthTag(raw.subarray(12,28))
      return JSON.parse(Buffer.concat([cipher.update(raw.subarray(28)),cipher.final()]).toString())
    }
  }
}
export async function locked(sql,config,fn){
  const {owner}=config,box=envelope(config)
  return sql.begin(async tx=>{
    await tx`select set_config('ascend.mail_owner',${owner},true)`
    const [row]=await tx`select envelope from ascend_mail.store where owner_id=${owner} for update`
    need(row,'storage')
    const record=row.envelope===null?{}:box.open(row.envelope)
    const before=JSON.stringify(record)
    const value=await fn(record,tx)
    if(before!==JSON.stringify(record)){
      const blob=Object.keys(record).length?box.seal(record):null
      const result=await tx`update ascend_mail.store set envelope=${blob} where owner_id=${owner}`
      need(result.count===1,'storage')
    }
    return value
  })
}
export async function vault(config,fn){
  const {project,host,password}=config.db
  need(/^[a-z0-9]{20}$/.test(project)&&process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')==='https://'+project+'.supabase.co'&&
    /^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(host)&&password,'storage')
  const sql=postgres({host,port:6543,database:'postgres',user:'ascend_mail_runtime.'+project,password,
    ssl:{ca,rejectUnauthorized:true,servername:host},max:1,fetch_types:false,prepare:false,
    connect_timeout:5,onnotice:()=>{},debug:false})
  try{return await locked(sql,config,fn)}finally{await sql.end({timeout:1})}
}
