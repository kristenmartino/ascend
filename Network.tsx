import {SortMenu} from './SortControls'
import {contacts,organizations,outreach,orderRows,lastContact} from './table-order.mjs'
import {useState} from 'react'
import {safeUrl} from './workflow.mjs'
import {strengths,channels,events,reason,noteDraft,profileId,networkLink,norm} from './career.mjs'
import s from './CareerHub.module.css'

function History({p,expanded}:any){
  const [query,search]=useState('')
  const messages=p.messages||[]
  if(!messages.length)return <p>No matched LinkedIn messages in this export.</p>
  const sent=messages.filter(m=>m.direction==='Sent').length
  const matches=messages.filter(m=>!query||norm(m.text).includes(norm(query)))
  return <details className={s.thread} open={expanded||undefined}>
    <summary>LinkedIn messages ({messages.length})</summary>
    <p>{sent} sent · {messages.length-sent} received · Newest first</p>
    <input type="search" aria-label="Search this conversation" placeholder="Search this conversation" value={query} onChange={e=>search(e.target.value)}/>
    <div className={s.history} tabIndex={0}>{matches.map((m,i)=><article key={m.at+i} className={m.direction==='Sent'?s.sent:''}>
      <small>{m.direction} · {new Date(m.at).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'America/New_York'})} ET</small>
      <p>{m.text||(m.withheld?'Text withheld by the sensitive data check.':'No text available in this import.')}</p>
    </article>)}{!matches.length&&<p>No message text matches.</p>}</div>
  </details>
}

function PersonEditor({hub,p,mode,ui,day,finish,close}:any){
  const {Modal,err}=ui
  const [fields,edit]=useState<any>(p?{...hub.get(p.key)}:{name:'',strength:'Unrated'})
  const [role,link]=useState(p?.current[0]?.key||'')
  const [event,record]=useState({date:day,channel:'LinkedIn',type:'Sent',note:''})
  const [error,warn]=useState(''),[copied,copy]=useState(false)
  const field=k=>({value:fields[k]||'',onChange:e=>{copy(false);edit({...fields,[k]:e.target.value})}})
  const logging=mode==='log',draft=mode==='draft'
  async function submit(e){
    e.preventDefault();warn('')
    try{
      if(!fields.name?.trim())throw Error('Enter a name.')
      const url=networkLink(fields.url)
      if(fields.url&&!url)throw Error('Check the LinkedIn profile link. Use a linkedin.com/in/ profile.')
      if(url&&hub.people.some(x=>x.key!==p?.key&&profileId(x.url)===profileId(url)))throw Error('This profile is already in your network.')
      if(logging&&(!event.date||event.date>day))throw Error('Choose today or a past date for an interaction.')
      const key=p?.key||profileId(url)||'p:'+crypto.randomUUID()
      const change={...fields,name:fields.name.trim(),url}
      if(logging)change.logs=[{...event,role,id:crypto.randomUUID()},...(fields.logs||[])]
      await hub.save([hub.patch(key,change)])
      finish(logging?'Outreach logged.':draft?'Draft saved. Nothing sent.':'Contact saved.',key)
    }catch(e){warn(err(e))}
  }
  return <Modal title={logging?'Log outreach':draft?'Draft note':p?'Edit contact':'Add person'} close={close} busy={hub.saving}>
    <form className={s.form} onSubmit={submit}>
      {logging||draft?<><h3>{p.name} · {p.company}</h3>
        <label>Related application<select value={role} onChange={e=>link(e.target.value)}><option value="">No specific role</option>
          {p.roles.map(x=><option value={x.key} key={x.key}>{x.title} · {x.applied||x.status}</option>)}</select></label>
        {logging?<><div className={s.fields}>
          <label>Activity<select value={event.type} onChange={e=>record({...event,type:e.target.value})}>{events.map(k=><option key={k}>{k}</option>)}</select></label>
          <label>Channel<select value={event.channel} onChange={e=>record({...event,channel:e.target.value})}>{channels.map(k=><option key={k}>{k}</option>)}</select></label>
          <label>Date<input type="date" required max={day} value={event.date} onChange={e=>record({...event,date:e.target.value})}/></label>
          <label>Next follow-up<input type="date" {...field('follow')}/></label></div>
          <label>What happened?<textarea rows={3} maxLength={2000} value={event.note} onChange={e=>record({...event,note:e.target.value})}/></label>
          <p>Record real activity only. Clear the follow-up date if no further action is needed.</p></>:
          <><button type="button" className={s.btn} onClick={()=>{edit({...fields,draft:noteDraft(p,hub.byRole.get(role))});copy(false)}}>Use a suggested draft</button>
            <label>Private draft<textarea rows={6} maxLength={4000} placeholder="Write a personal note…" {...field('draft')}/></label>
            <p>Review the conversation and personalize this. Copy it to send yourself, then log the activity.</p>
            <button type="button" className={s.link} disabled={!fields.draft} onClick={async()=>{try{await navigator.clipboard.writeText(fields.draft);copy(true)}catch{warn('Select the text and copy it manually.')}}}>{copied?'Copied':'Copy draft'}</button></>}
      </>:<>
        <div className={s.fields}>
          {[['name','Name','text',180],['company','Company','text',240],['title','Current role','text',220],['email','Email','email',250]].map(([k,label,type,max]:any)=>
            <label key={k}>{label}<input type={type} required={k==='name'} maxLength={max} {...field(k)}/></label>)}
        </div>
        <label>LinkedIn profile<input type="url" readOnly={!!p?.url} maxLength={400} placeholder="https://www.linkedin.com/in/…" {...field('url')}/></label>
        <div className={s.fields}><label>Relationship<select {...field('strength')}>{strengths.map(k=><option key={k}>{k}</option>)}</select></label>
          <label>Follow-up<input type="date" {...field('follow')}/></label></div>
        <label><input type="checkbox" checked={!!fields.verified} onChange={e=>edit({...fields,verified:e.target.checked})}/> I checked their current company and role</label>
        <label>Private notes<textarea rows={3} maxLength={5000} {...field('notes')}/></label>
      </>}
      {error&&<p role="alert">{error}</p>}
      <button className={s.primary} disabled={!!hub.saving}>{hub.saving||(logging?'Log activity':draft?'Save draft':'Save person')}</button>
    </form>
  </Modal>
}

function Detail({p,hub,ui,show,toHub,expanded}:any){
  const {dateLabel}=ui
  const role=p.current[0]||p.roles.slice().sort((a,b)=>(b.applied||'').localeCompare(a.applied||''))[0]
  return <aside className={s.detail}>
    <div className={s.head}><div className={s.kicker}>Contact details</div><span className={s.badge}>{p.verified?'Role verified':'Verify first'}</span></div>
    <div><h2>{p.name}</h2><p>{[p.title,p.company].filter(Boolean).join(' · ')}</p></div>
    <div className={s.row}>{networkLink(p.url)&&<a href={networkLink(p.url)} target="_blank" rel="noopener noreferrer">LinkedIn profile ↗</a>}
      {p.email&&<span>{p.email}</span>}</div>
    <History p={p} expanded={expanded}/>
    <div><div className={s.kicker}>Why this person</div><p>{reason(p)}</p>
      {role&&<p>{role.title} · {role.applied?dateLabel(role.applied)+' · ':''}{role.label}</p>}
      {p.roles.length>0&&<button className={s.link} onClick={()=>toHub('Applications',{company:p.company})}>See applications →</button>}</div>
    <div><b>{p.strength} · {p.follow?'Follow up '+dateLabel(p.follow):'No follow-up set'}</b>
      <p className={s.copy}>{p.notes||'Rate the relationship yourself. A connection alone doesn’t indicate a warm introduction.'}</p>
      <button className={s.link} onClick={()=>show('edit')}>Edit contact & follow-up</button></div>
    <div className={s.row}><button className={s.btn} onClick={()=>show('draft')}>{p.draft?'Review draft':'Draft note'}</button>
      <button className={s.btn} onClick={()=>show('log')}>Log outreach</button>
      {hub.planAccess&&<button className={s.primary} onClick={()=>show('plan')}>Add to Planner</button>}</div>
    {!!p.logs.length&&<div><div className={s.kicker}>Outreach log</div>
      <div className={s.history}>{p.logs.map((l,i)=><article key={l.id||i}><b>{l.type} · {l.channel}</b><small>{dateLabel(l.date)} {hub.byRole.get(l.role)?.title}</small><p>{l.note}</p></article>)}</div></div>}
  </aside>
}

export default function Network({hub,ui,day,focus,upload,toHub,say}:any){
  const {Metrics,Filter,Tabs,Paged,Plan,num,dateLabel}=ui
  const [tab,select]=useState(typeof window!=='undefined'&&window.location.hash==='#outreach'?'Outreach log':'People')
  const [company,employer]=useState(focus?.company||''),[query,search]=useState(''),[strength,rate]=useState(''),[scope,narrow]=useState(typeof window!=='undefined'&&window.location.hash==='#messages'?'With messages':'')
  const [chosen,pick]=useState(focus?.person||''),[mode,show]=useState('')
  const {people,targets,roles,meta,next}=hub
  const matched=people.filter(p=>p.target)
  const pastEmployers=people.filter(p=>p.roles.some(x=>x.archived||x.history))
  const companies=tab==='Companies',log=tab==='Outreach log'
  const [order,sort]=useState('')
  const change=value=>{sort(value);pick('')}
  const reset=()=>{employer('');search('');rate('');narrow('');change('')}
  function switchTab(t){
    reset();select(t)
    window.history.replaceState(null,'',window.location.pathname+window.location.search+(t==='Outreach log'?'#outreach':'#network'))
  }
  function atCompany(c){switchTab('People');employer(c)}
  function choose(key){
    pick(key)
    if(window.matchMedia?.('(max-width: 920px)').matches)
      requestAnimationFrame(()=>document.getElementById('network-detail')?.scrollIntoView({block:'start'}))
  }
  function finish(text,key){
    show('');say(text)
    if(mode==='add')switchTab('People')
    if(key)pick(key)
  }
  const scopes={'Target 200':p=>p.target,'Active roles':p=>p.current.length,'Past applications':p=>p.roles.some(x=>x.archived||x.history),
    'With messages':p=>p.messages?.length,'With email':p=>p.email,'Due now':p=>p.due}
  const filtered=companies?[]:people.filter(p=>(!company||norm(company)===norm(p.company))&&(!strength||p.strength===strength)&&
    (!scope||scopes[scope](p))&&(!log||p.logs.length)&&(tab!=='Follow-ups'||p.follow)&&
    (!query||norm([p.name,p.company,p.title,p.email,p.notes].join(' ')).includes(norm(query))))
  if(tab==='Follow-ups')filtered.sort((a,b)=>a.follow.localeCompare(b.follow))
  if(log)filtered.sort((a,b)=>b.logs[0].date.localeCompare(a.logs[0].date))
  const fields=companies?organizations:log?outreach:contacts
  const matches=companies?[]:orderRows(filtered,order,fields)
  const p=matches.find(p=>p.key===chosen)||matches[0]
  const orgs=new Map<string,any>()
  if(companies)for(const x of [...targets,...people,...roles]){
    const key=norm(x.company)
    if(!key||orgs.has(key))continue
    const target=hub.targetSet.has(key),contacts=hub.peopleBy.get(key)||[],jobs=hub.rolesBy.get(key)||[]
    orgs.set(key,{key,company:x.company,target,sector:x.sector,url:target?safeUrl(x.url):'',contacts,jobs,hook:x.hook})
  }
  const orgRows=orderRows([...orgs.values()].filter(c=>(!query||norm(c.company+' '+(c.sector||'')).includes(norm(query)))&&
    (scope==='Target 200'?c.target:scope==='With connections'?c.contacts.length:scope==='With roles'?c.jobs.length:true))
    .sort((a,b)=>Number(b.target)-Number(a.target)||b.contacts.length-a.contacts.length||a.company.localeCompare(b.company)),order,organizations)
  return <>
    <div className={s.head}><div><h1>Network</h1><p>Private contacts, conversation history and next steps</p></div>
      <div className={s.row}><button className={s.link} onClick={()=>upload('t')}>Import targets</button><button className={s.btn} onClick={()=>upload('p')}>Update LinkedIn</button>
        <button className={s.primary} onClick={()=>show('add')}>+ Add person</button></div></div>
    <Metrics items={[
      ['LinkedIn profiles',people.filter(p=>p.url).length,num(people.filter(p=>p.email).length)+' with email'],
      ['Target matches',matched.length,new Set(matched.map(p=>norm(p.company))).size+' of '+num(targets.length)+' employers'],
      ['RocketJob matches',pastEmployers.length,'People at past employers'],
      ['With messages',people.filter(p=>p.messages?.length).length,<button className={s.link} onClick={()=>{switchTab('People');narrow('With messages');window.history.replaceState(null,'','#messages')}}>{num(people.reduce((a,p)=>a+(p.messages?.length||0),0))} messages →</button>]
    ]}/>
    {meta&&<div className={s.fresh}><span>LinkedIn export · {dateLabel(meta.date)} · Imported {dateLabel(meta.imported)}</span>
      <b className={next<=day?s.warn:''}>{next<=day?'Refresh due':'Next refresh'} · {dateLabel(next)}</b><span>Every 30 days or after a networking event</span></div>}
    <div className={companies?'':s.split}>
      <div className={s.panel}>
        <Tabs items={['People','Companies','Outreach log','Follow-ups']} current={tab} onPick={switchTab}/>
        <div className={s.bar}><input type="search" aria-label="Search network" placeholder={companies?'Find a company':'Find a person or company'} value={query} onChange={e=>{search(e.target.value);pick('')}}/>
          {!companies&&<Filter label="Relationship" value={strength} change={rate} options={strengths}/>}
          <Filter label="All matches" value={scope} change={narrow} options={companies?['Target 200','With connections','With roles']:Object.keys(scopes)}/>
          <SortMenu label={'Sort '+tab.toLowerCase()} fields={Object.keys(fields)} {...{order,change}}
            defaults={[['',companies?'Targets first':log?'Recent activity':tab==='Follow-ups'?'Due first':'Suggested first']]}/>
          {company&&<button className={s.btn} onClick={()=>employer('')}>{company} ×</button>}
          <button className={s.link} onClick={reset}>Reset</button></div>
        {companies?<Paged key={JSON.stringify([tab,query,scope])} rows={orgRows} {...{order,change}} headers={['Company','Contacts','Applications','Outreach idea']} render={c=>
          <tr key={c.key}><td><b>{c.company}</b><small>{c.target?'Target · ':''}{c.sector}</small>{c.url&&<a href={c.url} target="_blank" rel="noopener noreferrer">Careers ↗</a>}</td>
            <td><button className={s.link} disabled={!c.contacts.length} onClick={()=>atCompany(c.company)}>{c.contacts.length} contacts</button></td>
            <td><button className={s.link} disabled={!c.jobs.length} onClick={()=>toHub('Applications',{company:c.company})}>{c.jobs.length} roles</button></td>
            <td>{c.hook||'—'}</td></tr>}/>:
          <Paged key={JSON.stringify([tab,query,strength,scope,company])} rows={matches} {...{order,change}} onPage={first=>pick(first?.key||'')} headers={log?['Person / Company','Last activity','Follow-up','Total']:['Person / Company','Relationship',tab==='Follow-ups'?'Follow-up':'Last contact','Roles']}
            empty={log?'Open a person and log your first outreach. Imported messages stay in their profile.':tab==='Follow-ups'?'No matching follow-ups. Set one in Edit contact.':'No matching contacts.'}
            render={x=>{
              const last=x.logs[0],contact=lastContact(x)
              return <tr key={x.key} className={x===p?s.selected:''}>
                <td><button className={s.link} aria-pressed={x===p} onClick={()=>choose(x.key)}>{x.name}</button>
                  <small>{[x.company,x.title].filter(Boolean).join(' · ')}</small>{x.target&&<span className={s.badge}>Target</span>}</td>
                <td>{log?<>{last.type}<small>{last.channel} · {last.date}</small></>:<>{x.strength}<small>{x.connected&&'Connected '+x.connected}</small></>}</td>
                <td>{log||tab==='Follow-ups'?<b className={x.due?s.warn:''}>{dateLabel(x.follow)}</b>:contact?<>{contact.label}<small>{contact.date}{contact.imported&&' · '+x.messages.length+' total'}</small></>:'—'}</td>
                <td>{log?x.logs.length:x.roles.length||'—'}</td></tr>
            }}/>}
        <small>{log?'Drafts and imported conversations don’t count as logged outreach.':'Employer matches ignore capitalization and outer spaces. Verify current roles before reaching out.'}</small>
      </div>
      {!companies&&<div id="network-detail">{p?<Detail expanded={scope==='With messages'} key={p.key} {...{p,hub,ui,show,toHub}}/>:<aside className={s.detail}><h3>No contact selected</h3><p>Choose People to review a profile, draft a note or log outreach.</p></aside>}</div>}
    </div>
    {mode==='plan'&&p&&<Plan {...{p,hub,day,finish}} close={()=>show('')}/>}
    {mode&&mode!=='plan'&&<PersonEditor {...{hub,ui,day,finish,mode}} p={mode==='add'?null:p} close={()=>show('')}/>}
  </>
}
