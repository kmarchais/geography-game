import { DatabaseSync } from 'node:sqlite'
import { createPracticeService } from '../../server/practice.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createRankingServer } from '../../server/ranking.mjs'

async function setup(t, practice) {
  let player = 0, time = Date.now()
  const server = createRankingServer({
    databasePath: ':memory:', practice, now: () => time, googleClientId: 'test',
    verifyGoogle: async nonce => ({ nonce, sub: 'designer-' + ++player, given_name: 'Guest' }),
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  function request(cookie, body, path = '/practice') {
    return fetch('http://127.0.0.1:' + server.address().port + '/atlas-api' + path, {
      method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Cookie: cookie ?? '' },
      body: JSON.stringify(body),
    })
  }
  async function login() {
    const challenge = await request(undefined, undefined, '/auth/challenge')
    const login = await request(challenge.headers.get('set-cookie').split(';')[0], { credential: (await challenge.json()).nonce }, '/auth/google')
    return login.headers.get('set-cookie').split(';')[0]
  }
  return { login, request, tomorrow: () => {time += 86400000} }
}
const prompt = { prompt: 'European capitals' }
const rule = { region: 'europe', ids: [], prompt: 'country', answer: 'capital', choices: 4, rounds: 10, points: 1, reviewMisses: true }

test('practice requires a session and a configured server key', async t => {
  const { login, request } = await setup(t, {})
  assert.equal((await request(undefined, prompt)).status, 401)
  assert.equal((await request(await login(), prompt)).status, 503)
  assert.deepEqual(await (await request()).json(), { enabled: false, remaining: 0 })
})

test('tool exchanges cost one request, with no identity or session sent to the model', async t => {
  const sent = []
  const { login, request } = await setup(t, { key: 'dummy', send: async (url, options) => {
    sent.push({ url, options })
    const [name, args] = [['set_stage', { number: 1, rule }], ['simulate_game', {}], ['export_game', { title: 'Europe' }]][sent.length - 1]
    return Response.json({ id: String(sent.length), status: 'completed', output: [
      { type: 'function_call', name, arguments: JSON.stringify(args), call_id: String(sent.length) },
    ] })
  } })
  const cookie = await login()
  for (const body of [{ ...prompt, player: 'other' }, { prompt: ' ' }, { ...prompt, initial: { version: 1, title: 'Bad', stages: [{...rule, region:'unknown'}] } }]) {
    assert.equal((await request(cookie, body)).status, 400)
  }
  const response = await request(cookie, prompt)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { enabled: true, remaining: 2, game: { version: 1, title: 'Europe', stages: [rule] } })
  assert.equal(sent.length, 3)
  for (const {url, options} of sent) {
    assert.equal(url, 'https://api.openai.com/v1/responses')
    assert.equal(options.headers.Authorization, 'Bearer dummy')
    assert.equal(JSON.parse(options.body).store, false)
    assert.ok(!options.body.includes(cookie) && !options.body.includes('designer-1'))
  }
  assert.equal(JSON.parse(sent[2].options.body).input.at(-1).call_id, '2')
})

test('concurrent attempts respect daily account and global limits, including failures', async t => {
  let calls = 0
  const { login, request, tomorrow } = await setup(t, { key: 'dummy', daily: 1, globalDaily: 2, send: async () => {
    calls++
    await new Promise(resolve => setTimeout(resolve, 30))
    return new Response('private provider error', {status: 500})
  } })
  const first = await login(), second = await login(), third = await login()
  const results = await Promise.all([request(first, prompt), request(first, prompt)])
  assert.deepEqual(results.map(r => r.status).sort(), [429, 502])
  assert.equal((await request(second, prompt)).status, 502)
  assert.equal((await request(third, prompt)).status, 429)
  assert.equal(calls, 2)
  tomorrow()
  assert.equal((await request(first, prompt)).status, 502)
  assert.equal(calls, 3)
})

test('provider and timeout errors restore the player allowance while daily totals retain spend', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const user = {id: 'player'}
  let step = 0
  const service = createPracticeService({
    db, transaction: fn => fn(), now: () => 0, countries: [], regional: [], key: 'dummy', callTimeout: 10,
    send: async (_, { signal }) => {
      step++
      if (step === 1) {return Response.json({status:'incomplete',usage:{input_tokens:28,output_tokens:4,input_tokens_details:{cached_tokens:8}}})}
      if (step === 2) {
        await new Promise(resolve => setTimeout(resolve, 25))
        signal.throwIfAborted()
      }
      return Response.json({status:'completed',output:[]})
    },
  })
  for (const [status, remaining] of [[502,3],[504,3],[422,2]]) {
    const result = await service.generate(user, prompt)
    assert.equal(result.status, status)
    assert.equal(result.body.remaining, remaining)
  }
  assert.deepEqual({...db.prepare('SELECT * FROM practice_daily').get()}, {
    day:0, attempts:3, refunds:2, responses:2, input_tokens:28, output_tokens:4, cached_tokens:8, missing_usage:1,
  })
})

test('oversized tool history stops locally as a design failure', async t => {
  let calls = 0
  const {login, request} = await setup(t, {key:'dummy', send: async () => {
    calls++
    return Response.json({status:'completed',output:Array.from({length:6}, (_, i) => ({
      type:'function_call',name:'search_geography',arguments:'{"region":"world"}',call_id:String(i),
    }))})
  }})
  const result = await request(await login(), prompt)
  assert.equal(result.status,422)
  assert.equal(calls,1)
  assert.equal((await result.json()).remaining,2)
})
