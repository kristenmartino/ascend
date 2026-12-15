import {nextOrder} from './table-order.mjs'
import s from './SortControls.module.css'

type Control={
  order:string
  change:(value:string)=>void
  fallback?:string
}
type Heading=Control & {label:string,table?:boolean,plain?:boolean}

export function SortHeading({label,order,change,fallback='',table=false,plain=false}:Heading){
  const keys=label.split(' / ')
  const active=keys.includes(order?.slice(1))&&/^[+-]/.test(order)
  const direction=active?(order[0]==='+'?'ascending':'descending'):undefined
  const controls=plain?label:<span className={s.group}>{keys.map((key,i)=>{
    const current=direction&&order.slice(1)===key?direction:undefined
    const hint=current==='descending'?'Restore default order':current?'Sort descending':'Sort ascending'
    return <span key={key} className={s.item}>{i>0&&<span className={s.divider} aria-hidden="true">/</span>}
      <button type="button" className={s.sort} data-active={!!current} title={hint}
        aria-label={key+(current?', sorted '+current:'')+'. '+hint}
        onClick={()=>change(nextOrder(order,key,fallback))}>
        {key}<svg aria-hidden="true" viewBox="0 0 12 16" width="12" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {current!=='descending'&&<path d="m2.5 6 3.5-3.5L9.5 6"/>}
          {current!=='ascending'&&<path d="m2.5 10 3.5 3.5 3.5-3.5"/>}
          {current&&<path d="M6 3v10"/>}
        </svg>
      </button>
    </span>
  })}</span>
  return table?<th scope="col" aria-sort={direction}>{controls}</th>:<div>{controls}</div>
}

type Menu=Control & {label:string,fields:string[],defaults:[string,string][]}
const dates=['Applied','Connected','Last contact','Last activity','Follow-up']
const numbers=['Fit','Score','Roles','Contacts','Applications','Connections','Messages','Total']
function direction(key:string,desc:boolean){
  if(dates.includes(key))return desc?'newest first':'oldest first'
  if(numbers.includes(key))return desc?'high to low':'low to high'
  if(key==='Relationship')return desc?'strongest first':'weakest first'
  return desc?'Z–A':'A–Z'
}
export function SortMenu({label,fields,defaults,order,change}:Menu){
  return <select aria-label={label} value={order} onChange={e=>change(e.target.value)}>
    {defaults.map(([value,title])=><option key={value} value={value}>{title}</option>)}
    {fields.map(key=><optgroup key={key} label={key}>
      <option value={'+'+key}>{key} · {direction(key,false)}</option>
      <option value={'-'+key}>{key} · {direction(key,true)}</option>
    </optgroup>)}
  </select>
}
