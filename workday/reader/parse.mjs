// Pure, shared parser for visible English Candidate Home tables. No network or browser state.
export function requireCheck(condition, message) {
  if (!condition) throw Object.assign(new Error(message), {name:'WorkdayInputError'})
}
export const validReq = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._-]{0,79}$/i.test(value)
export const mailbox = value => typeof value === 'string' && value.length <= 254 &&
  /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(value)
export function portal(raw, posting = false) {
  const error = 'Use the HTTPS Candidate Home link from this employer’s Workday confirmation.'
  requireCheck(typeof raw === 'string' && /^https:\/\//i.test(raw) && raw.length < 4096 && !/[\s\\#]|\/\.{1,2}\/|%2e/i.test(raw), error)
  let u
  try { u = new URL(raw) } catch { throw new Error(error) }
  const shared = /^wd\d{1,3}\.myworkdaysite\.com$/.test(u.hostname)
  requireCheck(u.protocol === 'https:' && !u.username && !u.password && !u.port &&
    (shared || /^[a-z0-9][a-z0-9-]{0,62}\.wd\d{1,3}\.myworkdayjobs\.com$/.test(u.hostname)), error)
  const parts = u.pathname.split('/').slice(1)
  const locale = /^[a-z]{2}-[A-Z]{2}$/.test(parts[0]) ? parts.shift() + '/' : ''
  const tenant = shared ? parts.splice(0,2) : []
  if (shared) requireCheck(tenant[0]==='recruiting' && /^[a-z0-9][a-z0-9-]{0,62}$/.test(tenant[1]||''),error)
  const name = parts.shift()
  requireCheck(/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(name || '') && !['job','userhome','login','signin','apply'].includes(name.toLowerCase()), error)
  const site = [...tenant,name].join('/')
  if (!posting) {
    requireCheck(/^userHome\/?$/i.test(parts.join('/')), error)
    const refs = u.searchParams.getAll('Job_Application_ID')
    requireCheck(refs.length <= 1 && (!refs.length || validReq(refs[0])), error)
    for (const k of u.searchParams.keys()) {
      requireCheck(k.toLowerCase() !== 'job_application_id' || k==='Job_Application_ID', error)
      requireCheck(!/redirect|return|target|dest|url|continue|next|callback/i.test(k), error)
    }
  }
  return { host:u.hostname, site, locale, home:u.origin+'/'+locale+site+'/userHome' }
}

const norm = value => value.trim().replace(/\s+/g,' ').toLowerCase()
const reqHeaders = ['requisition id','requisition','req id','job requisition id','job requisition','job req','job req id','job id','job requisition number','requisition number']
const statusHeaders = ['application status','status','my application status']
const taskHeaders = ['task','task name','action required','task title','to do','action item']
const dueHeaders = ['due','due date','due by']
function column(cells, names) {
  const hits = cells.flatMap((label,i) => names.includes(norm(label)) ? [i] : [])
  requireCheck(hits.length < 2, 'The table has ambiguous column headings. Review it in Workday.')
  return hits[0] ?? -1
}
export function safeLabel(value) {
  return typeof value === 'string' && value.length <= 120 &&
    /^[\p{L}\p{N} ,.'’()&+–—-]+$/u.test(value) && /\p{L}/u.test(value) &&
    !/www\.|[\w-]+\.[a-z]{2,}\b|token|password|passcode|verification code|cookie|session id|[a-z0-9_-]{32,}|\d{6}/i.test(value)
}
const taskKind = title => /interview/i.test(title) ? 'Interview' : /assessment/i.test(title) ? 'Assessment' : 'Task'
export function taskRow(title, due = '') {
  requireCheck(safeLabel(title), 'Review this task directly in Candidate Home. Its title cannot be saved.')
  if (due === '-' || due === '—') due = ''
  if (due) {
    const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(due)
    if (us) due = [us[3], us[1].padStart(2,'0'), us[2].padStart(2,'0')].join('-')
    requireCheck(/^\d{4}-\d{2}-\d{2}$/.test(due) && Number.isFinite(Date.parse(due)) &&
      new Date(due).toISOString().slice(0,10) === due, 'Review the task due date in Workday. Use YYYY-MM-DD or MM/DD/YYYY.')
  }
  return {kind:taskKind(title), title, due}
}

// Copy only the target requisition. Never infer it from title, application ID or a link.
export function readRows(text, requisition) {
  requireCheck(validReq(requisition) && typeof text === 'string' && text.length <= 100000, 'Check the requisition and copy a smaller table.')
  let columns = null, recognized = false, tasksSeen = false, noTasks = false
  const statuses = [], tasks = new Map()
  for (const line of text.split(/\r?\n/)) {
    if (/^(?:you have no tasks[.!]?|no (?:pending |outstanding )?tasks(?: to complete)?[.!]?|my tasks \(0\))$/i.test(line.trim())) noTasks = true
    const cells = line.split(line.includes('\t') ? '\t' : / {2,}/).map(v=>v.trim())
    if (cells.length < 2) {
      if (line.trim()) columns = null
      continue
    }
    const req = column(cells, reqHeaders)
    if (req >= 0) {
      const task = column(cells, taskHeaders), status = column(cells,statusHeaders)
      columns = {req,task,status,due:column(cells,dueHeaders),width:cells.length}
      if (task < 0 && status >= 0) recognized = true
      continue
    }
    if (!columns || cells[columns.req] !== requisition) continue
    requireCheck(cells.length === columns.width, 'A row is incomplete. Copy the full row with its column headings.')
    if (columns.task >= 0) {
      const title = cells[columns.task]
      if (/^(completed|canceled|cancelled|closed)$/i.test(cells[columns.status])) continue
      const task = taskRow(title, cells[columns.due])
      const id = norm(title)
      requireCheck(!tasks.has(id) || tasks.get(id).due === task.due, 'Conflicting task dates. Review them in Workday.')
      tasks.set(id,task)
      tasksSeen = true
    } else if (columns.status >= 0) {
      const status = cells[columns.status]
      requireCheck(safeLabel(status), 'The status is missing or contains unsupported text. Check Candidate Home.')
      statuses.push(status)
    }
  }
  requireCheck(recognized, 'Include the requisition ID and application status headings with the visible rows.')
  requireCheck(tasks.size <= 30 && !(tasksSeen && noTasks), 'Review the task list directly in Candidate Home.')
  return {statuses, tasks:[...tasks.values()], tasksVerified:tasksSeen || noTasks}
}

export function visibleAccount(text) {
  const addresses = new Set(text.toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/g) || [])
  requireCheck(addresses.size === 1, 'Include only the original signed-in account email with the application table.')
  return [...addresses][0]
}
