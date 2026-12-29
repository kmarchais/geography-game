import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import capitals from './capitals.json'
import { designPractice } from './designer'
import { practiceCatalog, startPractice } from './practice'
import { createDesigner, tools } from './tools'

const load = (name: string) => JSON.parse(readFileSync('public/data/globe/' + name + '.json', 'utf8'))
const catalog = practiceCatalog(load('countries'), load('regions'))
const rule = {
  region: 'europe', ids: [], prompt: 'country', answer: 'capital',
  choices: 4, rounds: 2, points: 3, reviewMisses: true,
}
function conversation(initial?: unknown) {
  const dispatch = createDesigner(catalog, initial)
  return (name: string, args: unknown = {}) => {
    const reply = dispatch({ name, arguments: JSON.stringify(args), call_id: 'sample' })
    expect(reply).toMatchObject({ type: 'function_call_output', call_id: 'sample' })
    return JSON.parse(reply.output)
  }
}

test('build, simulate, export and replay all European capitals from the shipped geography', () => {
  const call = conversation()
  expect(tools.every(t => t.strict && t.parameters.additionalProperties === false)).toBe(true)
  expect(call('search_geography', { region: 'world' }).result).toHaveLength(195)
  const europe = call('search_geography', { region: 'europe' }).result
  expect(europe).toHaveLength(49)
  expect(europe).toContainEqual(expect.objectContaining({ id: 'UKR', capital: 'Kyiv' }))
  expect(call('set_stage', { number: 1, rule: { ...rule, rounds: 49 } }).result.available).toBe(49)
  expect(call('simulate_game').result).toMatchObject({ possible: 147, maxTurns: 98 })
  const saved = call('export_game', { title: 'Europe' }).result
  const run = startPractice(catalog, saved)
  const seen = new Set()
  for (let i = 0; i < 49; i++) {
    const q = run.state().question!
    const target = catalog.find(c => c.country === q.value)!
    seen.add(target.id)
    expect(new Set(q.options.map(o => o.value)).size).toBe(4)
    expect(q.options).toContainEqual({ id: target.id, value: target.capital })
    expect(run.submit(q.turn, target.id).correct).toBe(true)
  }
  expect(seen.size).toBe(49)
  expect(run.state()).toEqual({ question: null, score: 147, possible: 147 })
})

test('misses receive one unscored review before the globe stage and stale turns cannot score', () => {
  const call = conversation()
  call('set_stage', { number: 1, rule: { ...rule, rounds: 1 } })
  call('set_stage', { number: 2, rule: { ...rule, ids: ['FRA'], rounds: 1, prompt: 'flag', answer: 'globe', choices: 0 } })
  const saved = call('export_game', { title: 'Mixed' }).result
  const run = startPractice(catalog, saved)
  expect(() => run.submit(1, 'USA')).toThrow('Invalid selection')
  const miss = run.submit(1, null)
  expect(() => run.submit(1, miss.solution)).toThrow('Inactive turn')
  expect(run.state().question?.review).toBe(true)
  run.submit(2, miss.solution)
  expect(run.state().question).toMatchObject({ stage: 2, value: 'fr', options: [] })
  run.submit(3, 'FRA')
  expect(run.state()).toEqual({ question: null, score: 3, possible: 6 })
  const edit = conversation(saved)
  expect(edit('remove_stage', { number: 1 }).result.stages).toBe(1)
  expect(call('simulate_game').result.stages).toHaveLength(2)
})

test('invalid edits preserve the draft and imported games are revalidated', () => {
  const call = conversation()
  expect(call('export_game', { title: 'Empty' }).error).toBeTruthy()
  expect(call('set_stage', { number: 2, rule }).error).toBeTruthy()
  call('set_stage', { number: 1, rule })
  for (const patch of [
    { choices: 1 }, { ids: ['FRA', 'FRA'] }, { ids: ['USA'] }, { region: 'unknown' },
    { answer: 'country' }, { rounds: 50 }, { script: 'ignored' }, { points: -1 },
  ]) {
    const invalid = { ...rule, ...patch }
    expect(call('set_stage', { number: 1, rule: invalid }).error).toBeTruthy()
    expect(() => startPractice(catalog, { version: 1, title: 'Invalid', stages: [invalid] })).toThrow()
  }
  expect(call('simulate_game').result.stages).toEqual([rule])
  expect(conversation()('simulate_game').error).toBeTruthy()
  expect(call('publish_score').error).toBeTruthy()
  expect(createDesigner(catalog)({ name: 'set_stage', arguments: '{', call_id: 'bad' }).output).toContain('Invalid JSON')
})

test('one player request can recover from tool errors and return a playable game', async () => {
  const calls = [
    ['search_geography', { region: 'europe' }],
    ['set_stage', { number: 1, rule: { ...rule, choices: 10 } }],
    ['set_stage', { number: 1, rule }],
    ['simulate_game', {}],
    ['export_game', { title: 'Europe' }],
  ] as const
  let index = 0
  const game = await designPractice(catalog, 'Revise European capitals', async request => {
    if (index === 2) {expect(request.input).toMatchObject([{ output: expect.stringContaining('error') }])}
    const [name, args] = calls[index++]!
    return { id: String(index), calls: [{ type: 'function_call', name, arguments: JSON.stringify(args), call_id: String(index) }] }
  })
  expect(startPractice(catalog, game).state().possible).toBe(6)
  await expect(designPractice(catalog, 'loop', async () => ({
    id: 'loop', calls: [{ type: 'function_call', name: 'simulate_game', arguments: '{}', call_id: 'a' }],
  }))).rejects.toThrow('limit reached')
})

test('every Atlas country has distinct English and French capital choices', () => {
  expect(Object.keys(capitals).sort()).toEqual(catalog.map(c => c.id).sort())
  for (const lang of ['en','fr'] as const) {
    const labels = Object.values(capitals).map(c => c[lang].trim())
    expect(labels.every(Boolean)).toBe(true)
    expect(new Set(labels).size).toBe(195)
  }
  expect(capitals.KAZ.en).toBe('Astana')
  expect(capitals.GNQ.en).toBe('Ciudad de la Paz')
  const call = conversation()
  for (const region of ['africa','asia','americas','oceania','world']) {
    expect(call('set_stage',{number:1,rule:{...rule,region}}).result.available).toBeGreaterThan(4)
  }
})
