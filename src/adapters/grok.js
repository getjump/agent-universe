import { basename, dirname, join } from 'node:path'

const n = x => (typeof x === 'number' && x > 0 ? x : 0)
const first = (o, ...keys) => { for (const k of keys) if (typeof o?.[k] === 'number') return n(o[k]) ; return 0 }

// Only the per-turn usage records of sessions/<workspace>/<session>/updates.jsonl are read.
export default [{
  id: 'grok', name: 'Grok Build', v: 1,
  find: ctx => ctx.roots('grok', ctx.env.GROK_HOME, join(ctx.home, '.grok')).flatMap(r => ctx.walk(join(r, 'sessions'), /[\\/]updates\.jsonl$/)),
  *read(path, ctx) {
    const sid = basename(dirname(path))
    let project
    try { project = decodeURIComponent(basename(dirname(dirname(path)))) } catch {}
    let model, idx = 0
    const byKey = new Map()
    for (const l of ctx.jsonl(path, '"modelId"', '"turn_completed"')) {
      const upd = l.params?.update
      model = l.params?._meta?.modelId || upd?._meta?.modelId || l.params?.modelId || l.modelId || model
      const u = upd?.sessionUpdate === 'turn_completed' && upd.usage
      if (!u) continue
      const rawIn = first(u, 'inputTokens', 'input_tokens'), rawOut = first(u, 'outputTokens', 'output_tokens')
      const total = u.totalTokens ?? u.total_tokens
      const cr0 = first(u, 'cachedReadTokens', 'cacheReadTokens'), cw = first(u, 'cachedWriteTokens', 'cacheWriteTokens')
      // input includes the cached-read part, unless a reported total says otherwise
      const inclusive = total === undefined || total === rawIn + rawOut
      const cr = inclusive ? Math.min(cr0, rawIn) : cr0
      const inp = inclusive ? rawIn - cr : rawIn
      if (!inp && !rawOut && !cr && !cw) continue
      const pid = upd.promptId || upd.prompt_id || l.params?._meta?.promptId
      const key = pid ? `grok:${sid}:prompt:${pid}` : `grok:${sid}:usage:${idx}`
      idx++
      const e = { key, ts: ctx.epoch(l.params?._meta?.agentTimestampMs ?? l.params?.timestamp ?? l.timestamp), provider: 'xai', model: model || 'grok-unknown', inp, cr, cw, out: rawOut, session: sid, project }
      const old = byKey.get(key)
      // a retransmitted turn keeps the more complete copy
      if (!old || inp + cr + cw + e.out >= old.inp + old.cr + old.cw + old.out) byKey.set(key, e)
    }
    yield* byKey.values()
  },
}]
