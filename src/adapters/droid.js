import { statSync } from 'node:fs'
import { basename, join } from 'node:path'

const n = x => (typeof x === 'number' && x > 0 ? x : 0)

// Droid keeps only one cumulative counter per session in <id>.settings.json, so each session is one event
// that is replaced (same key) whenever the totals grow.
export default [{
  id: 'droid', name: 'Factory Droid', v: 1,
  find: ctx => ctx.roots('droid', join(ctx.home, '.factory')).flatMap(r => ctx.walk(join(r, 'sessions'), /\.settings\.json$/)),
  *read(path, ctx) {
    const s = ctx.json(path), u = s?.tokenUsage
    if (!u) return
    const sid = basename(path).replace(/\.settings\.json$/, '')
    const inp = n(u.inputTokens), cr = n(u.cacheReadTokens), cw = n(u.cacheCreationTokens), out = n(u.outputTokens) + n(u.thinkingTokens)
    if (!inp && !cr && !cw && !out) return
    const model = !s.model || s.model === 'auto' ? s.effectiveFactoryRouterModel?.modelId || s.model || 'unknown' : s.model
    // the lock time is when the provider was picked, so a later file mtime is the better date
    const ts = Math.max(statSync(path).mtimeMs / 1000, ctx.epoch(s.providerLockTimestamp) || 0)
    yield { key: `droid:${sid}`, ts, provider: s.providerLock, model, inp, cr, cw, out, session: sid, whole: 1 }
  },
}]
