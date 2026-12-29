import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {createRankingServer} from '../../server/ranking.mjs'
import {CITIES} from '../../src/globe/cities.ts'

async function setup(t) {
  const server = createRankingServer({databasePath: ':memory:', countries: [{id: 'AAA', playable: true}], googleClientId: 'test', verifyGoogle: async nonce => ({sub: 'city-player', given_name: 'Player', nonce})})
  server.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => new Promise(resolve => server.close(resolve)))
  const base = `http://127.0.0.1:${server.address().port}`
  const request = (path, body, cookie) => fetch(base + path, {method: body === undefined ? 'GET' : 'POST', headers: {...(body === undefined ? {} : {'Content-Type': 'application/json'}), ...(cookie ? {Cookie: cookie} : {})}, ...(body === undefined ? {} : {body: JSON.stringify(body)})})
  const start = async () => {const r = await request('/runs?rules=5&mode=cities', {}); assert.equal(r.status, 201); return r.json()}
  return {request, start}
}

test('city API computes distances and scores, validates coordinates, and deduplicates retries', async t => {
  const {request, start} = await setup(t), run = await start(), path = `/runs/${run.id}/answers`
  assert.deepEqual(new Set(run.deck), new Set(CITIES.map(c => c.id)))
  for (const guess of [[181, 0], [0, 91], [0], ['0', 0], 'city-1', {}, [0, 0, 0]]) {assert.equal((await request(path, {index: 0, guess, elapsedMs: 0})).status, 400)}
  assert.equal((await request(path, {index: 1, guess: null, elapsedMs: 0})).status, 409)
  assert.equal((await request(path, {index: 0, guess: null, elapsedMs: 86400001})).status, 400)
  assert.equal((await request(path, {index: 0, guess: null, elapsedMs: 0, score: 5000})).status, 400)
  const guess = CITIES.find(c => c.id === run.deck[0]).center, body = {index: 0, guess, elapsedMs: 0}
  const first = await (await request(path, body)).json()
  assert.equal(first.score, 5000); assert.equal(first.answer.distanceKm, 0)
  assert.deepEqual(await (await request(path, body)).json(), first)
  assert.equal((await request(path, {...body, guess: null})).status, 409)
  const skipped = await (await request(path, {index: 1, guess: null, elapsedMs: 1})).json()
  assert.equal(skipped.score, 5000); assert.equal(skipped.answer.distanceKm, null)
  assert.equal((await request(`/runs/${run.id}/publish`, {claimToken: run.claimToken, playerId: randomUUID(), name: 'Early'})).status, 409)
  await request(`/runs/${run.id}/recording`, {claimToken: run.claimToken, status: 'stopped', networkIssues: []})
  assert.equal((await request(path, {index: 2, guess: null, elapsedMs: 2})).status, 409)
})

test('complete city runs have their own rankings and can be claimed into account history', async t => {
  const {request, start} = await setup(t), run = await start()
  let result
  for (let index = 0; index < 40; index++) {
    const r = await request(`/runs/${run.id}/answers`, {index, guess: CITIES.find(c => c.id === run.deck[index]).center, elapsedMs: index})
    assert.equal(r.status, 200); result = await r.json()
  }
  assert.equal(result.complete, true); assert.equal(result.score, 200000)
  const playerId = randomUUID(), publication = {claimToken: run.claimToken, playerId, name: 'City player'}
  assert.equal((await request(`/runs/${run.id}/publish`, publication)).status, 200)
  const board = await (await request('/leaderboard?rules=5&mode=cities')).json()
  assert.equal(board.length, 1); assert.equal(board[0].score, 200000); assert.equal(board[0].total, 40)
  assert.deepEqual(await (await request('/leaderboard?rules=4')).json(), [])
  assert.deepEqual(await (await request('/leaderboard?rules=4&mode=asia')).json(), [])
  assert.deepEqual(await (await request('/stats?rules=4')).json(), [])
  for (const query of ['?rules=4&mode=cities', '?rules=5', '?rules=5&mode=europe']) {assert.equal((await request('/runs' + query, {})).status, 400)}
  const challengeResponse = await request('/auth/challenge'), nonce = (await challengeResponse.json()).nonce
  const login = await request('/auth/google', {credential: nonce}, challengeResponse.headers.get('set-cookie').split(';')[0])
  const cookie = login.headers.get('set-cookie').split(';')[0]
  assert.equal((await request(`/runs/${run.id}/claim`, {claimToken: randomUUID()}, cookie)).status, 403)
  assert.equal((await request(`/runs/${run.id}/claim`, {claimToken: run.claimToken}, cookie)).status, 200)
  const history = await (await request('/scores/me?rules=5&mode=cities', undefined, cookie)).json()
  assert.equal(history[0].score, 200000)
  assert.equal((await request('/scores/me?rules=5&mode=cities')).status, 401)
  assert.deepEqual(await (await request('/stats/me?rules=4', undefined, cookie)).json(), [])
})
