import {createContext,useContext} from 'react'

// The page host can supply a scoped router. A normal Ascend tab has no
// approved hosted connector and continues to use its own browser model.
export const ModelContext=createContext<any>(null)
export function useModels(){
  const scoped=useContext(ModelContext)
  return scoped??(typeof window==='undefined'?undefined:(window as any).LanguageModel)
}
