import { z } from 'zod'
import { REGION_MODES, flagCode, type RegionalCountry } from '../regions.ts'
import type { Country } from '../geography'

import capitals from './capitals.json' with { type: 'json' }

export function practiceCatalog(world: Country[], regional: Pick<RegionalCountry, 'id' | 'regions'>[]) {
  const regions = new Map(regional.map(c => [c.id, c.regions]))
  return world.filter(c => c.playable).map(c => ({
    id: c.id, country: c.name, regions: regions.get(c.id) ?? [],
    flag: flagCode(c), capital: capitals[c.id as keyof typeof capitals]?.en,
  }))
}
export type Catalog = ReturnType<typeof practiceCatalog>
export const region = z.enum(['world', ...REGION_MODES])
const field = z.enum(['country', 'capital', 'flag'])
export const stage = z.strictObject({
  region,
  ids: z.array(z.string().regex(/^[A-Z]{3}$/)).max(195).describe('Empty selects the entire region. Otherwise restrict to these world IDs.'),
  prompt: field,
  answer: z.enum(['country', 'capital', 'flag', 'globe']),
  choices: z.int().min(0).max(6).describe('Zero for globe, otherwise 2 to 6.'),
  rounds: z.int().min(1).max(195),
  points: z.int().min(1).max(100),
  reviewMisses: z.boolean().describe('Retry each missed question once at the end of its stage for practice only.'),
})
export const mode = z.strictObject({
  version: z.literal(1),
  title: z.string().trim().min(1).max(80),
  stages: z.array(stage).min(1).max(8),
})
type Stage = z.infer<typeof stage>
type Place = Catalog[number]

export function selectRegion(catalog: Catalog, area: z.infer<typeof region>) {
  return catalog.filter(c => area === 'world' || c.regions.includes(area))
}

export function poolFor(catalog: Catalog, rule: Stage) {
  const pool = selectRegion(catalog, rule.region).filter(c => !rule.ids.length || rule.ids.includes(c.id))
  if (rule.ids.length && pool.length !== rule.ids.length) {throw Error('Use distinct IDs from the selected region')}
  if (rule.rounds > pool.length) {throw Error('Only ' + pool.length + ' distinct targets available')}
  if (rule.answer === 'globe' ? rule.choices !== 0 : rule.choices < 2 || rule.choices > pool.length) {
    throw Error('Use zero choices for globe or 2 to 6 choices within the pool size')
  }
  if (rule.prompt === rule.answer) {throw Error('Prompt and answer must differ')}
  for (const key of [rule.prompt, rule.answer]) {
    if (key === 'globe') {continue}
    const missing = pool.filter(c => !c[key])
    if (missing.length) {throw Error('Missing ' + key + ' for ' + missing.map(c => c.id).join(', '))}
    if (new Set(pool.map(c => c[key])).size !== pool.length) {throw Error('Ambiguous ' + key + ' in pool')}
  }
  return pool
}

function shuffle<T>(items: T[], random: () => number) {
  const copy = items.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
  }
  return copy
}

export function startPractice(catalog: Catalog, input: unknown, random = Math.random) {
  const definition = mode.parse(input)
  const stages = definition.stages.map(rule => {
    const pool = poolFor(catalog, rule)
    const targets = shuffle(pool, random).slice(0, rule.rounds)
    return { rule, pool, queue: targets.map(target => ({ target, review: false })) }
  })
  let index = 0
  let score = 0
  let turn = 0
  const possible = definition.stages.reduce((sum, s) => sum + s.points * s.rounds, 0)
  function next() {
    const current = stages[index]
    if (!current) {return null}
    const { rule, pool, queue } = current
    const { target, review } = queue[0]!
    const answer = rule.answer
    const others = shuffle(pool.filter(c => c !== target), random)
    const options = answer === 'globe' ? [] : shuffle([target, ...others.slice(0, rule.choices - 1)], random)
      .map((c: Place) => ({ id: c.id, value: c[answer]! }))
    return { turn: ++turn, stage: index + 1, review, prompt: rule.prompt, value: target[rule.prompt]!, answer, options }
  }
  let question = next()
  return {
    state: () => ({ question: structuredClone(question), score, possible }),
    submit(expectedTurn: number, id: string | null) {
      if (!question || expectedTurn !== turn) {throw Error('Inactive turn')}
      const valid = question.answer === 'globe' ? catalog : question.options
      if (id !== null && !valid.some(c => c.id === id)) {throw Error('Invalid selection')}
      const { rule, queue } = stages[index]!
      const { target, review } = queue.shift()!
      const correct = target.id === id
      if (correct && !review) {score += rule.points}
      if (!correct && !review && rule.reviewMisses) {queue.push({ target, review: true })}
      if (!queue.length) {index++}
      question = next()
      return { correct, solution: target.id, value: rule.answer === 'globe' ? target.id : target[rule.answer]! }
    },
  }
}
