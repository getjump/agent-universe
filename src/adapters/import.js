// Ready-made events from any other tool: JSONL in the format of README.md, or the JSON written by `tokscale graph --output`.
export default [{
  id: 'import', name: 'Import', v: 1,
  find: ctx => ctx.roots('import', '~/.agent-universe/import').flatMap(r => ctx.walk(r, /\.jsonl?$/)),
  *read(path, ctx) {
    if (path.endsWith('.json')) {
      for (const day of ctx.json(path)?.contributions || []) for (const c of day.clients || day.sources || []) {
        const id = c.client || c.source, t = c.tokens || {}
        yield {
          agent: id, key: `ts:${day.date}:${id}:${c.providerId}:${c.modelId}`, provider: c.providerId, model: c.modelId,
          ts: ctx.epoch(day.date + 'T12:00:00Z'), inp: t.input, cr: t.cacheRead, cw: t.cacheWrite, out: (t.output || 0) + (t.reasoning || 0),
          cost: c.cost, session: `${id}:${day.date}`, whole: 1,
        }
      }
      return
    }
    for (const d of ctx.jsonl(path)) if (d.agent && d.key && d.ts) yield { ...d, ts: ctx.epoch(d.ts) }
  },
}]
