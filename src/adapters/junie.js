import { statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

const first = (o, ...keys) => { for (const k of keys) if (o?.[k] != null && !isNaN(+o[k])) return Math.max(0, +o[k]); return 0 }

// ~/.junie/sessions/<id>/events.jsonl: LlmResponseMetadataEvent lists modelUsage rows, one per model call.
// The same event can be written again, so the key is made of the event time, model and numbers.
export default [{
  id: 'junie', name: 'Junie', v: 1,
  find: ctx => ctx.roots('junie', join(ctx.home, '.junie/sessions')).flatMap(r => ctx.walk(r, /[\\/]events\.jsonl$/)),
  *read(path, ctx) {
    const session = basename(dirname(path)), mtime = statSync(path).mtimeMs / 1000
    for (const d of ctx.jsonl(path, 'LlmResponseMetadataEvent')) {
      const e = d.event?.agentEvent
      if (e?.kind !== 'LlmResponseMetadataEvent' || !Array.isArray(e.modelUsage)) continue
      for (const [i, u] of e.modelUsage.entries()) {
        if (!u?.model) continue
        const inp = first(u, 'inputTokens', 'input'), cr = first(u, 'cacheInputTokens', 'cacheReadInputTokens', 'cacheRead')
        const cw = first(u, 'cacheCreateTokens', 'cacheCreationInputTokens', 'cacheWrite')
        const out = first(u, 'outputTokens', 'output') + first(u, 'reasoningTokens', 'reasoningOutputTokens', 'thinkingTokens')
        const cost = first(u, 'cost')
        if (!inp && !cr && !cw && !out && !cost) continue
        yield {
          key: `junie:${d.timestampMs}:${u.model}:${inp}:${cr}:${cw}:${out}:${i}`,
          ts: ctx.epoch(d.timestampMs) ?? mtime, session, model: u.model, provider: u.provider || undefined,
          inp, cr, cw, out, cost: cost || undefined,
        }
      }
    }
  },
}]
