import { checkDay, validDate, matchReminders } from './planner-engine.mjs'

const conflict='This plan changed in another tab. Copy unsaved text, reload the plan and try again.'
function verify(row,date){
  if(!row||row.plan_date!==date||!Number.isInteger(row.revision)||row.revision<1)
    throw Error('Cannot verify this plan. Reload to check the saved version.')
  if(row.data?.calendar&&row.data.calendar.date!==date)throw Error('Calendar date mismatch.')
  checkDay(row.data)
  return row
}
function validate(date,change){
  if(!validDate(date))throw Error('Choose a valid date.')
  if(change){
    if(!Number.isInteger(change.expected)||change.expected<0)throw Error(conflict)
    if(change.data?.calendar&&change.data.calendar.date!==date)throw Error('Calendar date mismatch.')
    checkDay(change.data)
  }
}

// Only reached in Ascend's development-only, unconfigured localhost preview.
export function localDay(storage,date,change){
  validate(date,change)
  const key='ascend.preview.planner.v1.'+date
  const raw=storage.getItem(key)
  const current=raw===null?null:verify(JSON.parse(raw),date)
  if(!change)return current
  if((current?.revision??0)!==change.expected)throw Error(conflict)
  let data=change.data
  if(change.matchReminders){
    const rules=[]
    for(let i=0;i<storage.length;i++){
      const k=storage.key(i)
      if(k?.startsWith('ascend.preview.planner.v1.'))rules.push(...(JSON.parse(storage.getItem(k)).data.reminderRules||[]))
    }
    data=matchReminders(data,rules)
  }
  const row={plan_date:date,revision:change.expected+1,data}
  storage.setItem(key,JSON.stringify(row))
  return row
}

// The server supplies owner_id from auth.uid(). Clients cannot choose another owner.
// New days are INSERT-only. A concurrent creation can never overwrite the first.
export async function remoteDay(config,session,date,change,request=fetch){
  validate(date,change)
  if(!session?.access_token||!session?.user?.id)throw Error('Sign in again.')
  const method=!change?'GET':change.expected===0?'POST':'PATCH'
  const params=new URLSearchParams({select:'owner_id,plan_date,revision,data'})
  if(method!=='POST'){
    params.set('plan_date','eq.'+date)
    params.set('owner_id','eq.'+session.user.id)
    if(change)params.set('revision','eq.'+change.expected)
  }
  let data=change?.data
  if(change?.matchReminders){
    const owner=session.user.id
    const filter=new URLSearchParams({select:'owner_id,rules:data->reminderRules',owner_id:'eq.'+owner,
      'data->reminderRules':'not.is.null',order:'plan_date.desc'})
    const res=await request(config.base+'/rest/v1/planner_days?'+filter,{
      method:'GET',cache:'no-store',credentials:'omit',headers:{apikey:config.key,Authorization:'Bearer '+session.access_token}
    })
    if(!res.ok)throw Error('Unable to check reminder settings. The calendar update was not saved.')
    const prefs=await res.json()
    if(!Array.isArray(prefs)||prefs.some(p=>p.owner_id!==owner||!Array.isArray(p.rules)))throw Error('Could not verify your private reminders.')
    data=matchReminders(data,prefs.flatMap(p=>p.rules))
  }
  const body=change?method==='POST'?{plan_date:date,data}:{revision:change.expected+1,data}:undefined
  let response
  try{
    response=await request(config.base+'/rest/v1/planner_days?'+params,{
      method,cache:'no-store',credentials:'omit',
      headers:{apikey:config.key,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json',Prefer:'return=representation'},
      body:JSON.stringify(body)
    })
  }catch{
    throw Error('Connection lost. Reload the plan to verify it before making another change.')
  }
  if(response.status===409)throw Error(conflict)
  if(!response.ok)throw Error('Private planner unavailable. Check access and setup, then reload.')
  const rows=await response.json()
  if(!Array.isArray(rows)||rows.length>1||rows.length===1&&rows[0].owner_id!==session.user.id)
    throw Error('Unable to verify planner access. Lock the workspace and sign in again.')
  if(!rows.length){
    if(change)throw Error(conflict)
    return null
  }
  const row=verify(rows[0],date)
  if(change&&row.revision!==change.expected+1)throw Error(conflict)
  return row
}

function period(dates){
  if(!Array.isArray(dates)||!dates.length||dates.length>31||
    dates.some((d,i)=>!validDate(d)||i>0&&Date.parse(d)-Date.parse(dates[i-1])!==86400000))
    throw Error('Select one day, week or month.')
}
export function localPeriod(storage,dates){
  period(dates)
  const courses=[]
  for(let i=0;i<storage.length;i++){
    const key=storage.key(i)
    if(!key?.startsWith('ascend.preview.planner.v1.'))continue
    const row=localDay(storage,key.split('.').at(-1))
    if(row?.data.finishedCourses)courses.push({plan_date:row.plan_date,completed:row.data.finishedCourses})
  }
  return {rows:dates.map(d=>localDay(storage,d)).filter(Boolean),courses}
}
export async function remotePeriod(config,session,dates,request=fetch){
  period(dates)
  const owner=session?.user?.id
  if(!owner||!session.access_token)throw Error('Sign in again.')
  const get=async course=>{
    const query=new URLSearchParams({owner_id:'eq.'+owner,order:'plan_date.desc',
      select:course?'owner_id,plan_date,completed:data->finishedCourses':'owner_id,plan_date,revision,data'})
    if(course)query.set('data->finishedCourses','not.is.null')
    else query.set('plan_date','in.('+dates.join(',')+')')
    const result=await request(config.base+'/rest/v1/planner_days?'+query,{method:'GET',cache:'no-store',credentials:'omit',
      headers:{apikey:config.key,Authorization:'Bearer '+session.access_token}})
    if(!result.ok)throw Error('Activity history unavailable. Reload to try again.')
    const rows=await result.json()
    if(!Array.isArray(rows)||new Set(rows.map(r=>r.plan_date)).size!==rows.length||
       rows.some(r=>r.owner_id!==owner||!validDate(r.plan_date)||(course?!Array.isArray(r.completed):!dates.includes(r.plan_date))))
      throw Error('Could not verify private activity history.')
    return course?rows:rows.map(r=>verify(r,r.plan_date))
  }
  const [rows,courses]=await Promise.all([get(false),get(true)])
  return {rows,courses}
}
