import { basename, dirname, join } from 'node:path'

const n = x => (typeof x === 'number' && x > 0 ? x : 0)
const DEFAULT_MODEL = 'mistral-medium-latest'

function model(meta) {
  const pinned = (meta.config?.active_model || meta.active_model || meta.model || '').trim()
  if (pinned) return pinned
  const models = Object.entries(meta.config?.models || {})
  return models.length === 1 ? models[0][1]?.alias || models[0][0] : DEFAULT_MODEL
}

// Usage is per session: meta.json stats (older) or the sum of completion records in journal/ (unified store).
export default [{
  id: 'vibe', name: 'Mistral Vibe', v: 1,
  find: ctx => ctx.roots('vibe', ctx.env.VIBE_HOME, join(ctx.home, '.vibe'))
    .flatMap(r => ctx.walk(join(r, 'logs/session'), /[\\/](meta\.json|session_[^\\/]*\.json)$/)),
  *read(path, ctx) {
    const root = ctx.json(path)
    if (!root) return
    const meta = root.metadata && typeof root.metadata === 'object' ? root.metadata : root
    let inp = 0, out = 0, cr = 0, cw = 0
    if (meta.stats && typeof meta.stats === 'object') {
      const s = meta.stats
      cr = n(s.session_cached_tokens)
      inp = Math.max(0, n(s.session_prompt_tokens) - cr)
      out = n(s.session_completion_tokens)
    } else {
      // cached and cache-write tokens are inside input_tokens, reasoning is inside output_tokens
      let rawIn = 0
      for (const f of ctx.walk(join(dirname(path), 'journal'), /\.jsonl$/)) {
        for (const l of ctx.jsonl(f, '"completion_succeeded"')) {
          const u = l.type === 'action_result' && l.payload?.result?.type === 'completion_succeeded' && l.payload.result.result?.usage
          if (!u) continue
          rawIn += n(u.input_tokens); out += n(u.output_tokens); cr += n(u.cached_input_tokens); cw += n(u.cache_write_tokens)
        }
      }
      inp = Math.max(0, rawIn - cr - cw)
    }
    if (!inp && !out && !cr && !cw) return
    const sid = meta.session_id || (basename(path) === 'meta.json' ? basename(dirname(path)) : basename(path, '.json'))
    const provider = Object.values(meta.config?.models || {}).find(m => m?.provider && m.provider !== 'mistral')?.provider
    yield { key: `vibe:${sid}`, ts: ctx.epoch(meta.start_time) ?? ctx.epoch(meta.end_time), provider: provider || 'mistralai', model: model(meta), inp, cr, cw, out, session: sid, project: meta.environment?.working_directory, whole: 1 }
  },
}]
