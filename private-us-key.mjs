// Private review labels only. Callers must check recipient, country conflicts,
// editable yes/no choices, saved consent and an empty new answer before use.
export function privateUsKey(label) {
  if (typeof label !== 'string' || label.length > 700) return ''
  const q = label.normalize('NFKC').trim().replace(/^[0-9]{1,3}[.)]\s*/, '')
    .replace(/\s+/g, ' ').replace(/\s*[✱*]$/, '').replace(/[?.:]$/, '').trim()
    .replace(/\b(?:United States(?: of America)?|U\.S(?:\.A)?|USA)\b\.?/gi, 'USA')
    .replace(/\bUS\b/g, 'USA').toLowerCase()
    .replace(/\s*\(e\.g\.,? h[-‐‑]1b(?: visa status)?(?:,? etc\.?)?\)/, '')
    .replace(/, /g, ' ')
  if (/^(?:are you (?:currently )?(?:legally )?authori[sz]ed to work|do you (?:currently )?have (?:the )?(?:legal right|legal authorization) to work) in (?:the )?usa$/.test(q)) return 'workUS'
  if (/^(?:do|will|would) you (?:now|currently) or (?:will you )?(?:at any time )?in the future (?:require|need) (?:employment visa |visa |employment |immigration )?sponsorship(?: for (?:an? )?(?:employment |work )?visa(?: status)?)?(?: to (?:legally )?work(?: legally)?(?: for (?:our|this) company)?)? in (?:the )?usa$/.test(q)) return 'sponsorUS'
  if (/^(?:do|will|would) you (?:require|need) (?:employment visa |visa |employment |immigration )?sponsorship(?: to (?:legally )?work)? in (?:the )?usa now or in the future$/.test(q)) return 'sponsorUS'
  return ''
}
