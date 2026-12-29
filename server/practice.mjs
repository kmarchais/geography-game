import { z } from 'zod'
import { DesignError, designPractice } from '../src/globe/agent/designer.ts'
import { mode, poolFor, practiceCatalog } from '../src/globe/agent/practice.ts'

const request = z.strictObject({ prompt: z.string().trim().min(1).max(2000), initial: mode.optional() })
function limit(value, fallback) {
  const count = Number(value ?? fallback)
  return Number.isSafeInteger(count) && count > 0 ? count : 0
}

function responses(key, send, record, callTimeout) {
  const history = []
  const deadline = AbortSignal.timeout(60000)
  return async ({ instructions, tools, input, max_output_tokens }) => {
    history.push(...(typeof input === 'string' ? [{ role: 'user', content: input }] : input))
    if (JSON.stringify(history).length > 96000) {throw new DesignError('Context limit')}
    const response = await send('https://api.openai.com/v1/responses', {
      method: 'POST', signal: AbortSignal.any([deadline, AbortSignal.timeout(callTimeout)]),
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-4.1-mini', store: false, instructions, tools, input: history, max_output_tokens }),
    })
    if (!response.ok) {throw Error('Provider unavailable')}
    const data = await response.json()
    record(data.usage)
    if (data.status !== 'completed' || !Array.isArray(data.output)) {throw Error('Incomplete response')}
    const calls = data.output.filter(item => item.type === 'function_call')
    history.push(...calls)
    return { calls }
  }
}

export function createPracticeService({ db, transaction, now, countries, regional, key, daily, globalDaily, send = fetch, callTimeout = 25000 }) {
  const perAccount = limit(daily, 3)
  const total = limit(globalDaily, 30)
  const enabled = Boolean(key && perAccount && total)
  if (enabled) {
    db.exec('CREATE TABLE IF NOT EXISTS practice_usage(day INTEGER, player TEXT, used INTEGER NOT NULL, PRIMARY KEY(day, player))')
    db.exec('CREATE TABLE IF NOT EXISTS practice_daily(day INTEGER PRIMARY KEY, attempts INTEGER DEFAULT 0, refunds INTEGER DEFAULT 0, responses INTEGER DEFAULT 0, input_tokens INTEGER DEFAULT 0, output_tokens INTEGER DEFAULT 0, cached_tokens INTEGER DEFAULT 0, missing_usage INTEGER DEFAULT 0)')
  }
  const catalog = practiceCatalog(countries, regional)
  const today = () => Math.floor(now() / 86400000)
  function status(user, day = today()) {
    if (!enabled || !user) {return { enabled, remaining: 0 }}
    const { mine, shared } = db.prepare('SELECT coalesce(sum(CASE WHEN player=? THEN used ELSE 0 END),0) AS mine, coalesce(sum(used),0) AS shared FROM practice_usage WHERE day=?').get(user.id, day)
    const attempts = db.prepare('SELECT attempts FROM practice_daily WHERE day=?').get(day)?.attempts ?? shared
    return { enabled, remaining: Math.max(0, Math.min(perAccount - mine, total - attempts)) }
  }
  async function generate(user, body) {
    if (!user) {return { status: 401, body: { error: 'signin' } }}
    if (!enabled) {return { status: 503, body: { error: 'disabled' } }}
    const parsed = request.safeParse(body)
    if (!parsed.success) {return { status: 400, body: { error: 'invalid' } }}
    const { prompt, initial } = parsed.data
    try {
      for (const stage of initial?.stages ?? []) {poolFor(catalog, stage)}
    } catch {return { status: 400, body: { error: 'invalid' } }}
    // Reserve synchronously before any provider I/O, including concurrent requests.
    const day = today()
    const reserved = transaction(() => {
      if (!status(user, day).remaining) {return false}
      db.prepare('DELETE FROM practice_usage WHERE day < ?').run(day)
      db.prepare('INSERT INTO practice_daily(day, attempts) SELECT ?, coalesce(sum(used),0)+1 FROM practice_usage WHERE day=? ON CONFLICT(day) DO UPDATE SET attempts=attempts+1').run(day, day)
      db.prepare('INSERT INTO practice_usage VALUES(?,?,1) ON CONFLICT(day,player) DO UPDATE SET used=used+1').run(day, user.id)
      return true
    })
    if (!reserved) {return { status: 429, body: status(user) }}
    function record(usage) {
      const known = Number.isSafeInteger(usage?.input_tokens) && Number.isSafeInteger(usage?.output_tokens)
      db.prepare('UPDATE practice_daily SET responses=responses+1,input_tokens=input_tokens+?,output_tokens=output_tokens+?,cached_tokens=cached_tokens+?,missing_usage=missing_usage+? WHERE day=?')
        .run(known ? usage.input_tokens : 0, known ? usage.output_tokens : 0, usage?.input_tokens_details?.cached_tokens ?? 0, known ? 0 : 1, day)
    }
    try {
      const game = await designPractice(catalog, prompt, responses(key, send, record, callTimeout), initial)
      return { status: 200, body: { game, ...status(user) } }
    } catch (error) {
      if (error instanceof DesignError) {return { status: 422, body: status(user) }}
      transaction(() => {
        db.prepare('UPDATE practice_usage SET used=used-1 WHERE day=? AND player=? AND used>0').run(day, user.id)
        db.prepare('UPDATE practice_daily SET refunds=refunds+1 WHERE day=?').run(day)
      })
      return { status: error?.name === 'TimeoutError' ? 504 : 502, body: status(user) }
    }
  }
  return { status, generate }
}
