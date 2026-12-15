export function memoryLog(){
  const events=[]
  return {events,
    async head(url){return structuredClone(events.findLast(e=>e.destination===url))},
    async start(id){return structuredClone(events.find(e=>e.run_id===id&&e.kind==='start'))},
    async insert(event){
      if(events.some(e=>e.destination===event.destination&&e.seq===event.seq))throw Error('Conflict')
      events.push(structuredClone(event))
      return structuredClone(event)
    }}
}
