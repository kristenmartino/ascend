export const address=entry=>entry?.emailAddress?.address?.trim().toLowerCase()
export function incoming(m,mailbox){
  const from=address(m?.from)
  return !!(m?.id&&m.isDraft===false&&from&&from!==mailbox&&
    (!m.sender||address(m.sender)===from)&&m.toRecipients?.some(r=>address(r)===mailbox))
}
