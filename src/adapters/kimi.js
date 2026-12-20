import { basename, dirname, join } from 'node:path'

const n = x => (typeof x === 'number' && x > 0 ? x : 0)
const DEFAULT_MODEL = 'kimi-for-coding'
const up = (p, k) => { for (; k > 0; k--) p = dirname(p); return p }

function tokens(u) {
  const inp = n(u?.input_other ?? u?.inputOther), out = n(u?.output)
  const cr = n(u?.input_cache_read ?? u?.inputCacheRead), cw = n(u?.input_cache_creation ?? u?.inputCacheCreation)
  return inp || out || cr || cw ? { inp, out, cr, cw } : null
}

export default [{
  id: 'kimi', name: 'Kimi CLI / Kimi Code', v: 1,
  find: ctx => ctx.roots('kimi', join(ctx.home, '.kimi'), ctx.env.KIMI_CODE_HOME, join(ctx.home, '.kimi-code')).flatMap(r => ctx.walk(join(r, 'sessions'), /[\\/]wire\.jsonl$/)),
  *read(path, ctx) {
    if (/[\\/]agents[\\/][^\\/]+[\\/]wire\.jsonl$/.test(path)) {
      // kimi-code: <root>/sessions/<workspace>/<session>/agents/<agent>/wire.jsonl
      const agent = basename(dirname(path)), sid = basename(up(path, 3))
      let reqModel
      const seen = new Set()
      for (const l of ctx.jsonl(path, '"llm.request"', '"usage.record"')) {
        if (l.agentId && l.agentId !== agent) continue
        const model = String(l.model || '').replace(/^kimi-code\//, '')
        const concrete = model && !/^__.*__$/.test(model) ? model : null
        if (l.type === 'llm.request') { if (concrete) reqModel = concrete; continue }
        if (l.type !== 'usage.record' || l.usageScope !== 'turn') continue
        const t = tokens(l.usage)
        if (!t) continue
        const key = `kimi:${sid}:${agent}:${l.time}:${t.inp}:${t.out}:${t.cr}:${t.cw}`
        if (seen.has(key)) continue
        seen.add(key)
        yield { key, ts: ctx.epoch(l.time), provider: 'moonshot', model: concrete || reqModel || DEFAULT_MODEL, ...t, session: sid }
      }
      return
    }
    // kimi-cli: <root>/sessions/<group>/<session>/wire.jsonl, the model is only in <root>/config.json
    const sid = basename(dirname(path))
    const model = ctx.json(join(up(path, 4), 'config.json'))?.model || DEFAULT_MODEL
    const byKey = new Map()
    let i = 0
    for (const l of ctx.jsonl(path, '"StatusUpdate"')) {
      const p = l.message?.type === 'StatusUpdate' && l.message.payload
      const t = p && tokens(p.token_usage)
      if (!t) continue
      const key = `kimi:${sid}:${p.message_id ?? `line${i}`}`
      i++
      byKey.set(key, { key, ts: ctx.epoch(l.timestamp), provider: 'moonshot', model, ...t, session: sid })
    }
    yield* byKey.values()
  },
}]
