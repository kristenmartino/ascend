// The key is namespaced by authenticated account and random take ID. Blob bytes
// stay in IndexedDB and are never included in planner saves or coaching links.
export async function clipStore(owner,id,op='get',blob){
  if(!owner||!id)throw Error('Choose a recording.')
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('ascend.practice',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('takes')
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>resolve(req.result)
  })
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('takes',op==='get'?'readonly':'readwrite')
      const table=tx.objectStore('takes'),key=owner+'/'+id
      const req=op==='put'?table.put(blob,key):op==='delete'?table.delete(key):table.get(key)
      tx.oncomplete=()=>resolve(req.result)
      tx.onabort=()=>reject(tx.error)
    })
  }finally{db.close()}
}
