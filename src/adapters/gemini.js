import { basename, join } from 'node:path'

const n = x => (typeof x === 'number' && x > 0 ? x : 0)

function event(m, sid, key, ctx) {
  const t = m.tokens
  if (!t || !m.model) return null
  const i = n(t.input), c = n(t.cached), o = n(t.output), th = n(t.thoughts), tool = n(t.tool)
  const cached_in_input = c > 0 && t.total === i + o + th + tool
  const inp = (cached_in_input ? i - Math.min(c, i) : i) + tool
  if (!inp && !c && !o && !th) return null
  return { key: `gemini:${sid}:${key}`, ts: ctx.epoch(m.timestamp), provider: 'google', model: m.model, inp, cr: c, out: o + th, session: sid }
}

export default [{
  id: 'gemini', name: 'Gemini CLI', v: 1,
  find: ctx => ctx.roots('gemini', ctx.env.GEMINI_CLI_HOME, join(ctx.home, '.gemini'))
    .flatMap(r => ctx.walk(join(r, 'tmp'), /[\\/]chats[\\/][^\\/]+\.jsonl?$/)),
  *read(path, ctx) {
    const stem = basename(path).replace(/\.jsonl?$/, '')
    if (path.endsWith('.json')) {
      const s = ctx.json(path)
      const sid = s?.sessionId || stem
      for (const [i, m] of (s?.messages || []).entries()) {
        const e = event(m, sid, m.id ?? i, ctx)
        if (e) yield e
      }
      return
    }
    // a later line with the same message id replaces the earlier one
    let sid = stem
    const byId = new Map()
    let i = 0
    for (const l of ctx.jsonl(path, '"sessionId"', '"tokens"')) {
      if (l.sessionId && !l.tokens) { sid = l.sessionId; continue }
      const e = l.tokens && event(l, sid, l.id ?? `n${i++}`, ctx)
      if (e) byId.set(e.key, e)
    }
    yield* byId.values()
  },
}]
