import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

const n = x => (typeof x === 'number' && x > 0 ? x : 0)
const NANO_AIU_PER_USD = 1e11

function usage(u, base) {
  const cr = n(u.cacheReadTokens), cw = n(u.cacheWriteTokens)
  const inp = Math.max(0, n(u.inputTokens) - cr - cw), out = n(u.outputTokens)
  if (!inp && !cr && !cw && !out) return null
  return { ...base, inp, cr, cw, out }
}

function hasUsageRecords(file, ctx) {
  if (!existsSync(file)) return false
  for (const l of ctx.lines(file)) if (l.includes('"session.usage_record"')) return true
  return false
}

export default [{
  id: 'copilot', name: 'GitHub Copilot CLI', v: 1,
  find: ctx => ctx.roots('copilot', join(ctx.home, '.copilot')).flatMap(r => [
    ...(existsSync(join(r, 'session-store.db')) ? [join(r, 'session-store.db')] : []),
    ...ctx.walk(join(r, 'session-state'), /[\\/]events\.jsonl$/),
  ]),
  *read(path, ctx) {
    if (path.endsWith('.db')) {
      const state = join(dirname(path), 'session-state')
      const rows = ctx.db(path, db => db.all(`
        SELECT e.id, e.session_id, e.model, e.copilot_usage_model, e.input_tokens, e.output_tokens, e.cache_read_tokens,
               e.cache_write_tokens, e.total_nano_aiu, e.created_at, s.cwd, s.created_at AS started
        FROM assistant_usage_events e LEFT JOIN sessions s ON s.id = e.session_id`))
      const covered = new Map()
      for (const r of rows) {
        if (!r.session_id) continue
        // a session whose events.jsonl has per-request usage is read from that file instead
        if (!covered.has(r.session_id)) covered.set(r.session_id, hasUsageRecords(join(state, r.session_id, 'events.jsonl'), ctx))
        if (covered.get(r.session_id)) continue
        const cost = n(r.total_nano_aiu) / NANO_AIU_PER_USD
        const e = usage({ inputTokens: r.input_tokens, outputTokens: r.output_tokens, cacheReadTokens: r.cache_read_tokens, cacheWriteTokens: r.cache_write_tokens }, {
          key: `copilot:${r.session_id}:${r.id}`, ts: ctx.epoch(r.created_at) ?? ctx.epoch(r.started),
          provider: 'github-copilot', model: r.copilot_usage_model || r.model || 'auto', session: r.session_id, project: r.cwd || undefined,
          ...(cost > 0 && { cost }),
        })
        if (e) yield e
      }
      return
    }
    let sid = basename(dirname(path)), cwd, model
    let i = 0
    for (const l of ctx.jsonl(path, '"session.start"', '"session.model_change"', '"session.usage_record"')) {
      const d = l.data || {}
      if (l.type === 'session.start') { sid = d.sessionId || sid; cwd = d.context?.cwd || d.context?.gitRoot || cwd }
      else if (l.type === 'session.model_change') { if (d.newModel && d.newModel !== 'auto') model = d.newModel }
      else if (l.type === 'session.usage_record') {
        const u = d.usage || l
        const nano = n(u.copilotUsage?.totalNanoAiu), cost = nano / NANO_AIU_PER_USD
        const e = usage(u, {
          key: `copilot:${sid}:${l.id ?? `line${i}`}`, ts: ctx.epoch(l.timestamp), provider: 'github-copilot',
          model: u.model || u.copilot_usage_model || model || 'unknown', session: sid, project: cwd,
          ...(cost > 0 && { cost }),
        })
        i++
        if (e) yield e
      }
    }
  },
}]
