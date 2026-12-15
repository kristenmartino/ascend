import Head from 'next/head'
import {useEffect,useState} from 'react'
import Workspace from './Workspace'
import {workspace,today} from './workflow.mjs'
import {localDay,localPeriod} from './planner-store.mjs'
import {changeDay,createDay} from './planner-engine.mjs'
import {spanFor} from './activity-model.mjs'

function example(){
  const rows=new Map()
  const storage={getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v),key:i=>Array.from(rows.keys())[i],get length(){return rows.size}}
  function seed(d,area,title,n,actual){
    const row=localDay(storage,d)
    let a:any=changeDay(row?.data||createDay(),{kind:'task',title,area,minutes:n},0)
    if(actual)a=changeDay(a,{kind:'log',entry:{title,area,minutes:actual,taskId:a.items.at(-1).id},complete:true},1060)
    localDay(storage,d,{data:a,expected:row?.revision||0})
  }
  seed(today(),'apply','Review a draft',30,20)
  seed(today(),'reach','Follow up',15,0)
  seed(spanFor(today(),'Day',-1)[0],'pmp','Study',60,75)
  return storage
}
export default function ActivitySample(){
  const [db,show]=useState(null)
  useEffect(()=>{if(!window.location.hash)window.location.hash='activity';show(example())},[])
  return <><Head><title>Activity sample</title><meta name="robots" content="noindex,nofollow"/></Head>
    {db&&<Workspace data={workspace({jobs:[
      {id:'one',company:'Example Labs',title:'Analytics Developer',status:'Saved',effortMinutes:30},
      {id:'two',company:'Demo Group',title:'Program Manager',status:'Interview',followUp:today()}
    ]})} preview owner="demo" actor="Sample" studyLinks={async()=>({})}
      refresh={()=>show(example())} save={async()=>false}
      planHistory={async d=>localPeriod(db,d)} planAccess={async(d,c)=>localDay(db,d,c)}/>}
  </>
}
