import {createContext} from 'react'

export type ReviewChange={digest:string,answers:string[],revision:number,files?:any[],until?:number}
export type ReviewResult={
  report:{
    screen:true, questions:Array<{key:string,label:string,kind:string,choices:string[],limit?:number,personal?:boolean,blocked?:boolean}>,
    digest:string,at:number,blocked?:string,reviewOnly?:boolean
  },
  answers:string[]|null,
  revision:number
  reviewedAt?:number
}
export type QuestionAction=(jobId:string,version:number,action:'read'|'save'|'confirm'|'approve',change?:ReviewChange)=>Promise<ReviewResult>
export const QuestionAccess=createContext<QuestionAction|null>(null)
