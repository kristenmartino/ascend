import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {blankJob, importSelected, previewImport, saveJob, scoreJob, workspace} from '../workflow.mjs'
import {collectLinks, queueLinks} from '../job-links.mjs'
import {pastePosting} from '../posting.mjs'
import {rankTrack} from './track-score.mjs'

const role = {company: 'Fiction', title: 'BI Developer', location: 'US remote',
  reqId: '12345', url: 'https://job-boards.greenhouse.io/example/jobs/12345'}
const description = 'Develop dashboards in Power BI, SQL, Python and Excel for weekly reporting and commercial teams. '.repeat(6).trim()
const ratings = {skills: 60, experience: 60, interest: 60, location: 60, compensation: 60}

async function intake(route, data, actor) {
  if (route === 'link') {
    const readPosting = async () => ({...role, description, checkedAt: '2026-12-14'})
    return queueLinks(data, await collectLinks(role.url, {data, readPosting}), actor).next
  }
  if (route === 'manual') {
    const draft = pastePosting({...blankJob(), ...role, ratings: {...ratings}, unrated: false}, description)
    return saveJob(data, draft, actor)
  }
  const file = JSON.stringify([{...role, requisition_id: role.reqId, full_job_description: description, overall_score: 92}])
  const [row] = previewImport(file, data.jobs)
  assert.equal(row.kind, 'new')
  return importSelected(data, [row.job], actor)
}

// Fixture only. Core will supply the identity, posting revision, checks and assessment.
const current = {evidence: 'e1', preferences: 'p1', rubric: 'r1', evaluator: 'v1'}
const eligibility = {identity: 'unique', history: 'clear', opening: 'open', pipeline: 'active',
  posting: 'full', profile: 'available', requirements: 'clear'}
const revision = text => createHash('sha256').update(text).digest('hex')
const known = rating => ({rating, reason: 'Synthetic match', sources: ['fixture']})
const assessment = {...current, id: 'Fiction-12345', posting: revision(description), factors: {
  qualification_fit: known(80), interview_likelihood: known(70), time_to_income: known(100),
  compensation: known(60), career_alignment: known(40), location_flexibility: known(100),
  differentiation: known(80), networking: known(25)
}}

test('one mock assessment ranks consistently across offline intake routes and actors', async () => {
  const legacy = {link: ['Fit', 82.5], manual: ['Fit', 60], sourced: ['Source', 92]}
  for (const actor of ['candidate@example.org', 'helper@example.org']) {
    for (const [route, expected] of Object.entries(legacy)) {
      const data = saveJob(workspace({jobs: [], automatedSubmissionsPaused: true}),
        {...blankJob(), company: 'Elsewhere', title: 'Planner', resume: 'Approved draft'}, 'reviewer', 'approve')
      data.dailyBatch = {ids: [data.jobs[0].id]}
      const original = structuredClone(data)
      const next = await intake(route, data, actor)
      const [job] = next.jobs
      assert.deepEqual(next.jobs.slice(1), original.jobs)
      assert.deepEqual(next.dailyBatch, original.dailyBatch)
      assert.equal(next.automatedSubmissionsPaused, true)
      assert.deepEqual([job.updatedBy, job.url, job.status], [actor, role.url, 'Saved'])
      const {kind, score} = scoreJob(job, next.weights)
      assert.deepEqual([kind, score], expected)
      if (route === 'manual') assert.deepEqual(job.ratings, ratings)
      if (route === 'link') assert.ok(job.autoFit)
      if (route === 'sourced') assert.equal(job.sourceScore, 92)

      const before = structuredClone(next)
      const row = {id: job.company + '-' + job.reqId, posting: revision(job.description), eligibility, assessment}
      for (const [track, value, hundredths] of [['A', 77.2, 7720], ['B', 68.3, 6825]]) {
        const result = rankTrack([row], track, current)
        assert.deepEqual(result.held, [])
        assert.deepEqual(result.ranked, [{id: assessment.id, score: value, hundredths, coverage: 100}])
      }
      const pending = {...row, assessment: {...assessment, factors: {...assessment.factors, compensation: null}}}
      for (const [track, coverage] of [['A', 91], ['B', 90]]) {
        const result = rankTrack([pending], track, current)
        assert.deepEqual(result.ranked, [])
        assert.deepEqual(result.held, [{id: assessment.id, reason: 'pending', coverage, unknown: ['compensation']}])
      }
      assert.deepEqual(next, before)
    }
  }
})
