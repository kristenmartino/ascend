// Ratings are 0–100. Weights are relative and editable.
export function rank(ratings, weights = {skills:40, experience:25, interest:15, location:10, compensation:10}) {
  const entries = Object.entries(weights)
  const total = entries.reduce((sum,[,w])=>sum+w,0)
  if (!Number.isFinite(total) || total <= 0) throw new RangeError('Choose positive total weight')
  const contributions = {}
  for (const [key,w] of entries) {
    if (!Number.isFinite(w) || w<0) throw new RangeError(key)
    if (!w) continue
    const value = ratings[key]
    if (!Number.isFinite(value) || value<0 || value>100) throw new RangeError(key)
    contributions[key] = value*w/total
  }
  return {score:Object.values(contributions).reduce((a,b)=>a+b,0), contributions}
}
