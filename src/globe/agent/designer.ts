import { createDesigner, tools } from './tools.ts'
import { mode, type Catalog } from './practice.ts'

export class DesignError extends Error {}

interface Call {
  type: 'function_call'
  name: string
  arguments: string
  call_id: string
}

type Reply = ReturnType<ReturnType<typeof createDesigner>>
type Request = {
  instructions: string
  input: string | Reply[]
  tools: typeof tools
  max_output_tokens: number
}
type Respond = (request: Request) => Promise<{ calls: Call[] }>

// The host owns authentication, quota reservation and Responses transport.
// Pass only completed responses and their function calls to this loop.
export async function designPractice(catalog: Catalog, prompt: string, respond: Respond, initial?: unknown) {
  if (!prompt.trim() || prompt.length > 2000) {throw new DesignError('Provide a request of 1 to 2000 characters')}
  const dispatch = createDesigner(catalog, initial)
  const instructions = [
    'Design an unranked Atlas geography game using only the supplied tools.',
    'Use search_geography for IDs and coverage. Capitals use one conventional answer per country.',
    'Use set_stage for sequential rounds. Inspect an existing draft with simulate_game before editing.',
    'Check the simulation, fix tool errors, then call export_game with a short title.',
    'Never invent unsupported mechanics. If the request is impossible, stop without exporting.',
    initial === undefined ? 'Start with an empty draft.' : 'An existing draft is loaded.',
  ].join(' ')
  let input: Request['input'] = prompt
  let remaining = 20
  for (let step = 0; step < 8; step++) {
    const response = await respond({
      instructions, input, tools, max_output_tokens: 2048,
    })
    if (!response.calls.length) {throw new DesignError('No playable game proposed')}
    remaining -= response.calls.length
    if (remaining < 0) {throw new DesignError('Too many tool calls')}
    const outputs: Reply[] = []
    for (const call of response.calls) {
      const reply = dispatch(call)
      if (call.name === 'export_game') {
        const { result } = JSON.parse(reply.output)
        if (result) {return mode.parse(result)}
      }
      outputs.push(reply)
    }
    input = outputs
  }
  throw new DesignError('Game design request limit reached')
}
