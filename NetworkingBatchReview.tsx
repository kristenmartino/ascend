'use client'

import {useId, useState} from 'react'

const purposes = {
  A: 'Applied', B: 'Reconnect', C1: 'LinkedIn recommendation',
  C2: 'Reference permission', C3: 'Written recommendation'
}
type Purpose = keyof typeof purposes
type Contact = {
  id: string // canonical private person key, deduplicated by the caller
  name: string
  unavailable?: string
  evidenceVersion: string
  roles: {key: string, label: string}[]
}
type Suggestion = {text: string, blockers: string[], warnings: string[]}
type Draft = {
  id: string
  purpose: Purpose
  roleKey: string
  text: string
  basis: string
  ready: boolean
}
type Props = {
  contacts: Contact[]
  drafts: Draft[]
  suggest: (person: Contact, purpose: Purpose, roleKey: string) => Suggestion
  // Bind #73 reviewDraftText to the current Eastern date and seasonal settings.
  reviewText: (text: string) => Pick<Suggestion, 'blockers'|'warnings'>
  onChange: (drafts: Draft[]) => void
}

// Derive readiness from current evidence on every review, including after reload.
// The caller must recheck before persisting or using a ready item.
export function reviewItem({contacts, suggest, reviewText}: Pick<Props, 'contacts'|'suggest'|'reviewText'>, draft: Draft) {
  const matches = contacts.filter(p => p.id === draft.id)
  const person = matches.length === 1 ? matches[0] : undefined
  const needsRole = draft.purpose === 'A' || draft.purpose === 'C3'
  const roleMissing = needsRole && (!draft.roleKey ||
    person?.roles.filter(r => r.key === draft.roleKey).length !== 1)
  const result = person && !person.unavailable && !roleMissing
    ? suggest(person, draft.purpose, draft.roleKey)
    : {text:'', warnings:[], blockers:[!person ? 'Check contact identity.' :
        person.unavailable || 'Choose a role.']}
  const basis = JSON.stringify([person?.evidenceVersion, draft.purpose, draft.roleKey, result.text])
  const stale = !!draft.basis && draft.basis !== basis
  const edited = typeof reviewText === 'function' ? reviewText(draft.text) : undefined
  const blockers = [...result.blockers, ...(edited?.blockers ?? ['Draft validation unavailable.'])]
  const warnings = [...new Set([...result.warnings, ...(edited?.warnings ?? [])])]
  if (!person?.evidenceVersion?.trim()) blockers.push('Refresh contact evidence.')
  if (!Object.prototype.hasOwnProperty.call(purposes, draft.purpose)) blockers.push('Choose a valid purpose.')
  if (stale) blockers.push('Details changed. Review the new suggestion before continuing.')
  if (!draft.text.trim() || /\[[^\]]+\]|\{\{[^}]+\}\}/.test(draft.text))
    blockers.push('Complete the draft and remove placeholders.')
  const eligible = !!draft.basis && !blockers.length
  return {person, result, basis, stale, blockers, warnings, eligible, ready: eligible && draft.ready === true}
}

export default function NetworkingBatchReview(props: Props) {
  const {contacts, drafts, onChange} = props
  const [selected, select] = useState('')
  const prefix = useId()
  const ids = new Set(drafts.map(d => d.id))
  const seen = new Set<string>()
  const duplicate = new Set<string>()
  for (const p of contacts) {
    if (seen.has(p.id)) duplicate.add(p.id)
    seen.add(p.id)
  }
  if (ids.size !== drafts.length || drafts.length > 10)
    return <p role="alert">Resolve duplicate contacts or oversized batches before review.</p>

  const current = drafts.find(d => d.id === selected) || drafts[0]
  const review = current && reviewItem(props, current)
  function update(fields: Partial<Draft>) {
    onChange(drafts.map(d => d === current ? {...d, ready:false, ...fields} : d))
  }
  function remove() {
    if (current.text && !window.confirm('Remove this draft from the batch?')) return
    onChange(drafts.filter(d => d !== current))
    select('')
  }
  function applySuggestion() {
    const text = review.result.text
    if (current.text && current.text !== text &&
        !window.confirm('Replace your current text with the suggestion?')) return
    update({text, basis:review.basis})
  }

  return <section aria-label="Networking batch" style={{overflowWrap:'anywhere', minWidth:0}}>
    <h3>Review outreach ({drafts.length}/10)</h3>
    <label>Add contact{' '}
      <select style={{maxWidth:'100%'}} value="" disabled={drafts.length >= 10}
        onChange={event => {
          const id = event.target.value
          if (!id || ids.has(id) || drafts.length >= 10) return
          const matches = contacts.filter(p => p.id === id)
          if (matches.length !== 1 || matches[0].unavailable) return
          onChange([...drafts, {id, purpose:'B', roleKey:'', text:'', basis:'', ready:false}])
          select(id)
        }}>
        <option value="">Choose a person</option>
        {contacts.map((p,i) => {
          const reason = p.unavailable || (ids.has(p.id) ? 'Already selected' :
            duplicate.has(p.id) ? 'Check identity' : '')
          return <option key={i} value={p.id} disabled={!!reason}>{p.name}{reason && ' — '+reason}</option>
        })}
      </select>
    </label>
    <div>{drafts.map((d,i) => {
      const item = reviewItem(props, d)
      return <button type="button" key={d.id} aria-pressed={d === current}
        onClick={() => select(d.id)}>{item.person?.name || 'Contact '+(i+1)}
        {item.ready ? ' · Ready' : ' · Draft'}</button>
    })}</div>
    {current && <div key={current.id}>
      <h4>{review.person?.name || 'Unavailable contact'}</h4>
      <label>Purpose{' '}
        <select style={{maxWidth:'100%'}} value={current.purpose}
          onChange={e => update({purpose:e.target.value as Purpose, roleKey:''})}>
          {Object.entries(purposes).map(([code,label]) =>
            <option key={code} value={code}>{label}</option>)}
        </select>
      </label>
      {(current.purpose === 'A' || current.purpose === 'C3') &&
        <label>Role{' '}
          <select style={{maxWidth:'100%'}} value={current.roleKey}
            onChange={e => update({roleKey:e.target.value})}>
            <option value="">Choose a role</option>
            {review.person?.roles.map(r => <option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
        </label>}
      {review.result.text && <>
        <p style={{whiteSpace:'pre-wrap'}}>{review.result.text}</p>
        <button type="button" onClick={applySuggestion}>Use suggestion</button>
      </>}
      {review.stale && review.result.text && !review.result.blockers.length &&
        <button type="button" onClick={() => update({basis:review.basis})}>
          I checked the changes. Keep my wording
        </button>}
      <p><label htmlFor={prefix}>Editable draft</label></p>
      <textarea id={prefix} rows={8} style={{width:'100%', boxSizing:'border-box'}}
        value={current.text} onChange={e => update({text:e.target.value, basis:current.basis || review.basis})}/>
      <div role="status">{[...review.warnings,...review.blockers].map((line,i) =>
        <p key={i}>{line}</p>)}</div>
      <button type="button" disabled={!review.eligible}
        onClick={() => update({ready:!review.ready})}>{review.ready ? 'Reopen' : 'Mark ready'}</button>
      <button type="button" onClick={remove}>Remove from batch</button>
    </div>}
  </section>
}
