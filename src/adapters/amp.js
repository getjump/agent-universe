import { basename } from 'node:path'

const n = x => (typeof x === 'number' && x > 0 ? x : 0)

// Local threads: ~/.local/share/amp/threads/T-*.json. Per-message usage is preferred; the usage ledger
// is only used for threads whose messages carry none.
export default [{
  id: 'amp', name: 'Amp', v: 1,
  find: ctx => ctx.roots('amp', ctx.dataHome('amp')).flatMap(r => ctx.walk(r, /[\\/]threads[\\/]T-[^\\/]*\.json$/)),
  *read(path, ctx) {
    const t = ctx.json(path)
    if (!t) return
    const sid = t.id || basename(path, '.json'), created = ctx.epoch(t.created)
    const out = []
    for (const [i, m] of (t.messages || []).entries()) {
      const u = m.role === 'assistant' && m.usage
      if (!u?.model) continue
      out.push({ k: m.messageId ?? i, model: u.model, ts: u.timestamp, inp: u.inputTokens, out: u.outputTokens, cr: u.cacheReadInputTokens, cw: u.cacheCreationInputTokens })
    }
    if (!out.length) {
      for (const [i, e] of (t.usageLedger?.events || []).entries()) {
        if (e.model) out.push({ k: `L${e.toMessageId ?? i}`, model: e.model, ts: e.timestamp, inp: e.tokens?.input, out: e.tokens?.output, cr: e.tokens?.cacheReadInputTokens, cw: e.tokens?.cacheCreationInputTokens })
      }
    }
    for (const o of out) {
      const inp = n(o.inp), cr = n(o.cr), cw = n(o.cw), outTok = n(o.out)
      if (!inp && !cr && !cw && !outTok) continue
      yield { key: `amp:${sid}:${o.k}`, ts: ctx.epoch(o.ts) ?? created, model: o.model, inp, cr, cw, out: outTok, session: sid }
    }
  },
}]
