import { statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

const t = b => Math.max(0, +b?.tokens || 0)

// session-usage.json keeps only per-model totals of the whole workspace session, so one event per model.
// Reasoning is a separate bucket there; the other buckets do not overlap.
export default [{
  id: 'mux', name: 'Mux', v: 1,
  find: ctx => ctx.roots('mux', join(ctx.home, '.mux/sessions')).flatMap(r => ctx.walk(r, /[\\/]session-usage\.json$/)),
  *read(path, ctx) {
    const d = ctx.json(path), session = basename(dirname(path))
    if (!d?.byModel) return
    const ts = ctx.epoch(d.lastRequest?.timestamp) ?? statSync(path).mtimeMs / 1000
    for (const [name, u] of Object.entries(d.byModel)) {
      const i = name.indexOf(':'), inp = t(u.input), cr = t(u.cached), cw = t(u.cacheCreate), out = t(u.output) + t(u.reasoning)
      if (!inp && !cr && !cw && !out) continue
      const cost = ['input', 'cached', 'cacheCreate', 'output', 'reasoning'].reduce((s, k) => s + (+u[k]?.cost_usd || 0), 0)
      yield { key: `mux:${session}:${name}`, ts, session, model: name.slice(i + 1), provider: i > 0 ? name.slice(0, i) : undefined, inp, cr, cw, out, cost: cost || undefined, whole: 1 }
    }
  },
}]
