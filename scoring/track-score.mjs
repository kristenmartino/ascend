// Offline calculation only. Core supplies evaluated factors and independent eligibility.
export const WEIGHTS_V1 = Object.freeze({
  A: Object.freeze({
    qualification_fit: 25, interview_likelihood: 18, time_to_income: 20, compensation: 9,
    career_alignment: 8, location_flexibility: 11, differentiation: 5, networking: 4
  }),
  B: Object.freeze({
    qualification_fit: 25, interview_likelihood: 20, time_to_income: 5, compensation: 10,
    career_alignment: 20, location_flexibility: 10, differentiation: 5, networking: 5
  })
})
const keys = Object.keys(WEIGHTS_V1.A)
const tracks = ['A', 'B']
const nonblank = value => typeof value === 'string' && value.trim().length > 0
const percent = value => Number.isInteger(value) && value >= 0 && value <= 100
const token = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value)
const record = value => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value))
const identified = row => record(row) && Object.hasOwn(row, 'id') && token(row.id)
const exact = (value, names) => record(value) && Reflect.ownKeys(value).length === names.length &&
  names.every(name => Object.hasOwn(value, name))

function validFactor(value) {
  if (value === null) return true
  if (!exact(value, ['rating', 'reason', 'sources'])) return false
  const {rating, reason, sources} = value
  return percent(rating) && nonblank(reason) && Array.isArray(sources) &&
    sources.length > 0 && [...sources].every(nonblank)
}

function weightKey(weights) {
  if (!exact(weights, tracks) || !tracks.every(track => {
    const vector = weights[track]
    return exact(vector, keys) && keys.every(k => percent(vector[k])) &&
      keys.reduce((sum, k) => sum + vector[k], 0) === 100
  })) throw new TypeError('Expected two complete weight vectors of 100 points each.')
  // Changing only the weights reuses the assessment but identifies a different comparison.
  return 'v1/' + tracks.map(track => keys.map(k => weights[track][k]).join(',')).join('/')
}

function missingFactors(factors) {
  return keys.filter(k => factors[k] === null)
}

function calculate(factors, weights, unknown) {
  // Count the missing ratings themselves. Even a zero-weight factor needs evidence.
  if (unknown.length) return {coverage: 100 - unknown.reduce((sum, k) => sum + weights[k], 0)}
  let hundredths = 0
  const points = {}
  for (const k of keys) {
    const weighted = factors[k].rating * weights[k]
    hundredths += weighted
    points[k] = weighted / 100
  }
  return {score: Math.floor((hundredths + 5) / 10) / 10, hundredths, coverage: 100, points}
}

function validFactors(factors) {
  return exact(factors, keys) && keys.every(k => validFactor(factors[k]))
}

export function scoreTracks(factors, weights = WEIGHTS_V1) {
  const weightsVersion = weightKey(weights)
  if (!validFactors(factors)) throw new TypeError('Expected eight supported ratings or explicit unknowns.')
  const unknown = missingFactors(factors)
  return {
    weightsVersion, unknown,
    A: calculate(factors, weights.A, unknown), B: calculate(factors, weights.B, unknown)
  }
}

// This is a projection from trusted checks, never a verdict taken from a posting or model.
const required = {
  identity: 'unique', history: 'clear', opening: 'open', pipeline: 'active',
  posting: 'full', profile: 'available', requirements: 'clear'
}
const versions = ['evidence', 'preferences', 'rubric', 'evaluator']
const bindings = ['id', 'posting', ...versions]

function holdReason(row, current, duplicates) {
  if (duplicates.has(row.id)) return 'duplicate'
  if (!exact(row, ['id', 'posting', 'eligibility', 'assessment']) || !token(row.posting)) return 'invalid'
  if (!exact(row.eligibility, Object.keys(required)) ||
    !Object.entries(required).every(([key, value]) => row.eligibility[key] === value)) return 'held'
  const a = row.assessment
  if (a == null) return 'pending'
  if (!exact(a, [...bindings, 'factors']) || !bindings.every(k => token(a[k]))) return 'invalid'
  if (a.id !== row.id || a.posting !== row.posting || versions.some(k => a[k] !== current[k])) return 'stale'
  if (!validFactors(a.factors)) return 'invalid'
  return null
}

export function rankTrack(rows, track, current, weights = WEIGHTS_V1) {
  if (!tracks.includes(track) || !exact(current, versions) || !versions.every(k => token(current[k]))) {
    throw new TypeError('Select one track and all current assessment versions.')
  }
  const weightsVersion = weightKey(weights)
  if (!Array.isArray(rows)) throw new TypeError('Expected a list of opportunities.')
  const seen = new Set(), duplicates = new Set()
  for (const row of rows) {
    if (!identified(row)) continue
    if (seen.has(row.id)) duplicates.add(row.id)
    seen.add(row.id)
  }
  const ranked = [], held = []
  for (const [index, row] of rows.entries()) {
    if (!identified(row)) {
      held.push({index, reason: 'invalid'})
      continue
    }
    const reason = holdReason(row, current, duplicates)
    if (reason) {
      held.push({id: row.id, reason})
      continue
    }
    const {factors} = row.assessment
    const unknown = missingFactors(factors)
    const {score, hundredths, coverage} = calculate(factors, weights[track], unknown)
    if (unknown.length) held.push({id: row.id, reason: 'pending', coverage, unknown})
    else ranked.push({id: row.id, score, hundredths, coverage})
  }
  ranked.sort((a, b) => b.hundredths - a.hundredths ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return {track, weightsVersion, ranked, held}
}
