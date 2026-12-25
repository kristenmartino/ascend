import {createContext,useContext,type ReactNode} from 'react'

// Outside the signed-in hosted provider the browser model remains local.
export const HostedContext=createContext<{automatic:boolean,alert:ReactNode}>({automatic:false,alert:null})
export function useHosted(){return useContext(HostedContext)}
export const ModelContext=createContext<any>(null)
export function useModels(){
  const scoped=useContext(ModelContext)
  return scoped??(typeof window==='undefined'?undefined:(window as any).LanguageModel)
}
