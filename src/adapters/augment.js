import { statSync } from 'node:fs'
import { basename, join } from 'node:path'

const n = x => Math.max(0, +x || 0)

// ~/.augment/sessions/<id>.json: chatHistory turns; a finished turn has token_usage on a response node.
// Input and cache buckets are separate (Anthropic style). Unfinished turns carry partial usage and are skipped.
export default [{
  id: 'augment', name: 'Augment Code', v: 1,
  find: ctx => ctx.roots('augment', join(ctx.home, '.augment/sessions')).flatMap(r => ctx.walk(r, /\.json$/)),
  *read(path, ctx) {
    const s = ctx.json(path), session = s?.sessionId || basename(path, '.json')
    if (!Array.isArray(s?.chatHistory)) return
    for (const [i, turn] of s.chatHistory.entries()) {
      const ex = turn?.exchange
      const u = turn?.completed === true && ex?.response_nodes?.map(x => x?.token_usage).filter(x => x && Object.values(x).some(n)).pop()
      if (!u) continue
      yield {
        key: `augment:${session}:${ex.request_id || turn.sequenceId || i}`,
        ts: ctx.epoch(turn.finishedAt) ?? statSync(path).mtimeMs / 1000, session,
        model: ex.model_id?.trim() || s.agentState?.modelId || 'unknown',
        inp: n(u.input_tokens), out: n(u.output_tokens), cr: n(u.cache_read_input_tokens), cw: n(u.cache_creation_input_tokens),
      }
    }
  },
}]
