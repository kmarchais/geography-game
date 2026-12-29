import { z } from 'zod'
import { mode, poolFor, region, selectRegion, stage, startPractice, type Catalog } from './practice.ts'

const slot = z.int().min(1).max(8)
const specs = {
  search_geography: {
    description: 'List available world IDs, names, flags and capitals in a region. Missing capitals cannot be used.',
    schema: z.strictObject({ region }),
  },
  set_stage: {
    description: 'Append or replace a stage by number, starting at 1 without gaps. Use different prompt and answer fields. Globe picks accept a world ID.',
    schema: z.strictObject({ number: slot, rule: stage }),
  },
  remove_stage: {
    description: 'Remove a stage and renumber later stages.',
    schema: z.strictObject({ number: slot }),
  },
  simulate_game: {
    description: 'Inspect the draft, sample a question and check maximum turns by skipping every prompt.',
    schema: z.strictObject({}),
  },
  export_game: {
    description: 'Return a validated, replayable practice definition for the player to accept. Does not publish or store it.',
    schema: z.strictObject({ title: mode.shape.title }),
  },
}

export const tools = Object.entries(specs).map(([name, spec]) => {
  const parameters = z.toJSONSchema(spec.schema, { target: 'draft-7' })
  delete parameters.$schema
  return { type: 'function' as const, name, description: spec.description, strict: true, parameters }
})

// One instance per conversation. No model-supplied code, URLs or player identity.
export function createDesigner(catalog: Catalog, initial?: unknown) {
  const stages = initial === undefined ? [] : mode.parse(initial).stages
  for (const rule of stages) {poolFor(catalog, rule)}
  function execute(name: string, args: unknown) {
    switch (name) {
      case 'search_geography':
        return selectRegion(catalog, specs.search_geography.schema.parse(args).region)
      case 'set_stage': {
        const { number, rule } = specs.set_stage.schema.parse(args)
        if (number > stages.length + 1) {throw Error('Next stage number is ' + (stages.length + 1))}
        const pool = poolFor(catalog, rule)
        stages[number - 1] = rule
        return { number, available: pool.length, stages: stages.length }
      }
      case 'remove_stage': {
        const { number } = specs.remove_stage.schema.parse(args)
        if (number > stages.length) {throw Error('Stage does not exist')}
        stages.splice(number - 1, 1)
        return { stages: stages.length }
      }
      case 'simulate_game': {
        specs.simulate_game.schema.parse(args)
        const run = startPractice(catalog, { version: 1, title: 'Preview', stages }, () => 0.5)
        const preview = run.state()
        let question = preview.question
        let maxTurns = 0
        while (question) {
          run.submit(question.turn, null)
          maxTurns++
          question = run.state().question
        }
        return { ...preview, stages: structuredClone(stages), maxTurns }
      }
      case 'export_game': {
        const { title } = specs.export_game.schema.parse(args)
        return mode.parse({ version: 1, title, stages })
      }
      default: throw Error('Unknown practice tool')
    }
  }
  return (call: { name: string; arguments: string; call_id: string }) => {
    const reply = (result: unknown) => ({
      type: 'function_call_output' as const, call_id: call.call_id, output: JSON.stringify(result),
    })
    try {
      if (call.arguments.length > 8192) {throw Error('Tool arguments too large')}
      return reply({ result: execute(call.name, JSON.parse(call.arguments)) })
    } catch (error) {
      if (error instanceof z.ZodError) {return reply({ error: z.prettifyError(error).slice(0, 512) })}
      return reply({ error: error instanceof SyntaxError ? 'Invalid JSON' : String(error) })
    }
  }
}
