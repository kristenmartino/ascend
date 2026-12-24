// Synthetic fixtures only. No production import.
import {bindHistory} from './prior.mjs'
export function fictional(data,revision=10){
  return bindHistory(data,{owner:'fictional',session:'test',revision,rows:[],count:0,complete:true,current:()=>true})
}
export function snapshotCopy(row){
  const copy=structuredClone(row)
  fictional(copy.data,copy.revision)
  return copy
}
