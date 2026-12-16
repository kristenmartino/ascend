import test from 'node:test'
import assert from 'node:assert/strict'
import {scoreTracks} from './track-score.mjs'

const keys = [
  'qualification_fit', 'interview_likelihood', 'time_to_income', 'compensation',
  'career_alignment', 'location_flexibility', 'differentiation', 'networking'
]
const weights = {A: [25, 18, 20, 9, 8, 11, 5, 4], B: [25, 20, 5, 10, 20, 10, 5, 5]}
const known = rating => ({rating, reason: 'private explanation', sources: ['private citation']})
const record = values => Object.fromEntries(keys.map((key, i) => [key, values[i]]))
const uniform = rating => record(keys.map(() => rating === null ? null : known(rating)))

test('a single set of ratings gives two independent scores without exposing evidence', () => {
  const input = record([80, 70, 100, 60, 40, 100, 80, 25].map(known))
  const original = structuredClone(input)
  const result = scoreTracks(input)
  assert.deepEqual(input, original)
  assert.deepEqual(scoreTracks(Object.fromEntries(Object.entries(input).reverse())), result)
  assert.deepEqual([result.A.score, result.B.score], [77.2, 68.3])
  assert.deepEqual(result.A.points, record([20, 12.6, 20, 5.4, 3.2, 11, 4, 1]))
  assert.deepEqual(result.B.points, record([20, 14, 5, 6, 8, 10, 4, 1.25]))
  assert.doesNotMatch(JSON.stringify(result), /private explanation|private citation/)
})

test('both tracks retain the full scale and round half up only after summing', () => {
  for (const rating of [0, 1, 50, 99, 100]) {
    const {A, B} = scoreTracks(uniform(rating))
    assert.deepEqual([A.score, B.score, A.coverage, B.coverage], [rating, rating, 100, 100])
  }
  const {A, B} = scoreTracks({...uniform(50), networking: known(51)})
  assert.deepEqual([A.score, B.score], [50, 50.1])
})

test('each rating increases only its own contribution by its track weight', () => {
  for (const [i, key] of keys.entries()) {
    const input = uniform(0)
    for (let rating = 0; rating <= 100; rating++) {
      input[key] = known(rating)
      const scores = scoreTracks(input)
      for (const [track, vector] of Object.entries(weights)) {
        const hundredths = rating * vector[i]
        assert.deepEqual(scores[track].points, record(keys.map(k => k === key ? hundredths / 100 : 0)))
        assert.equal(scores[track].score, Math.floor((hundredths + 5) / 10) / 10)
      }
    }
  }
})

test('unknown is neutral and loses weighted coverage while supported zero and 50 both count', () => {
  const unknown = uniform(null)
  const baseline = scoreTracks(unknown)
  for (const [track, vector] of Object.entries(weights)) {
    assert.deepEqual([baseline[track].score, baseline[track].coverage], [50, 0])
    for (const [i, key] of keys.entries()) {
      const neutral = scoreTracks({...unknown, [key]: known(50)})[track]
      const zero = scoreTracks({...unknown, [key]: known(0)})[track]
      assert.deepEqual(neutral.points, baseline[track].points)
      assert.deepEqual([neutral.score, zero.score], [50, 50 - vector[i] / 2])
      assert.deepEqual([neutral.coverage, zero.coverage], [vector[i], vector[i]])
    }
  }
})

test('missing, extra, malformed and unsupported factors fail validation', () => {
  const valid = uniform(50)
  const {networking, ...missing} = valid
  for (const input of [null, [], missing, {...valid, bonus: networking}]) {
    assert.throws(() => scoreTracks(input))
  }
  const invalid = [
    undefined, 0, {}, ...[-1, 101, 12.5, NaN, Infinity, '50', null, true].map(known),
    {...networking, reason: '  '}, {...networking, reason: 1},
    ...[undefined, [], 'id', [' '], [123], ['id', '']].map(sources => ({...networking, sources}))
  ]
  for (const value of invalid) assert.throws(() => scoreTracks({...valid, networking: value}))
})
