import { basename, join } from 'node:path'

export default [{
  id: 'hermes', name: 'Hermes', v: 1,
  find: ctx => ctx.roots('hermes', ctx.env.HERMES_HOME, '~/.hermes').flatMap(r => ctx.walk(r, /[\\/]state\.db$/)
    .filter(p => p === join(r, 'state.db') || /[\\/]profiles[\\/][^\\/]+[\\/]state\.db$/.test(p))),
  // Hermes stores totals per session, so one event here is a whole session.
  read: (path, ctx) => ctx.db(path, db => db.all('SELECT * FROM sessions WHERE input_tokens+output_tokens+cache_read_tokens>0').map(r => ({
    key: 'h:' + r.id, provider: r.billing_provider, model: r.model, ts: ctx.epoch(r.started_at), inp: r.input_tokens, cr: r.cache_read_tokens,
    cw: r.cache_write_tokens, out: r.output_tokens, session: r.id, sub: r.parent_session_id ? 1 : 0, cost: r.actual_cost_usd ?? r.estimated_cost_usd,
    project: r.cwd, whole: 1,
  }))),
}, {
  id: 'commandcode', name: 'Command Code', v: 1,
  find: ctx => ctx.roots('commandcode', '~/.commandcode/projects').flatMap(r => ctx.walk(r, /(?<!\.checkpoints)\.jsonl$/)),
  *read(path, ctx) {
    let session = basename(path, '.jsonl'), model, project
    for (const d of ctx.jsonl(path)) {
      if (d.type === 'session') { session = d.id || session; project = d.cwd }
      model = d.model || model
      const u = d.usage
      if (!u || d.message?.role !== 'assistant') continue
      const cr = u.cacheReadTokens || 0, cw = u.cacheWriteTokens || 0
      yield {
        key: `cc:${d.id}:${d.timestamp}`, provider: 'command-code', model, ts: ctx.epoch(d.timestamp), inp: Math.max((u.inputTokens || 0) - cr - cw, 0),
        cr, cw, out: u.outputTokens, cost: u.costUsd, session, project,
        tools: (Array.isArray(d.message.content) ? d.message.content : []).filter(b => /^tool[-_]?(use|call)$/i.test(b?.type))
          .map(b => [b.id || b.toolCallId, b.name || b.toolName]),
      }
    }
  },
}, {
  id: 'cursor', name: 'Cursor', v: 1,
  find: ctx => ctx.appData('Cursor/User/globalStorage/state.vscdb').filter(ctx.exists),
  read: (path, ctx) => ctx.db(path, db => {
    const models = new Map(), out = []
    for (const r of db.each("SELECT key k, value v FROM cursorDiskKV WHERE key LIKE 'composerData:%'")) {
      try { models.set(r.k.split(':')[1], JSON.parse(r.v).modelConfig?.modelName) } catch {}
    }
    for (const r of db.each("SELECT key k, value v FROM cursorDiskKV WHERE key LIKE 'bubbleId:%'")) {
      let d
      try { d = JSON.parse(r.v) } catch { continue }
      const ts = ctx.epoch(d?.createdAt), session = r.k.split(':')[1]
      // Cursor stopped writing token counts locally, so most responses arrive with zeros.
      if (d?.type === 2 && ts) out.push({ key: 'cu:' + r.k, provider: 'cursor', model: models.get(session) || 'default', ts,
        inp: d.tokenCount?.inputTokens, out: d.tokenCount?.outputTokens, session })
    }
    return out
  }),
}]
