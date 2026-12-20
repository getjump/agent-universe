import { join } from 'node:path'

const num = x => Math.max(0, +x || 0)
const modelOf = json => { try { return JSON.parse(json).model_name?.trim() } catch {} }

// sessions.db: usage_ledger has one row per response (newer Goose); sessions has running totals.
// Totals not covered by dated ledger rows are emitted as one extra event per session.
export default [{
  id: 'goose', name: 'Goose', v: 1,
  find(ctx) {
    const root = ctx.env.GOOSE_PATH_ROOT
    const dirs = [root && join(root, 'data/sessions'), ctx.dataHome('goose/sessions'), ctx.dataHome('Block/goose/sessions'),
      ...ctx.appData('goose/sessions'), ...ctx.appData('Block/goose/data/sessions')]
    return ctx.roots('goose', ...dirs).flatMap(d => ctx.walk(d, /sessions\.db$/))
  },
  read: (path, ctx) => ctx.db(path, db => {
    if (!db.has('sessions', 'model_config_json')) return []
    const out = [], all = {}, dated = {}
    const add = (m, k, v) => { m[k] ||= [0, 0, 0]; v.forEach((x, i) => m[k][i] += x) }
    const sessions = new Map(db.all(`SELECT * FROM sessions WHERE model_config_json IS NOT NULL`).map(s => [s.id, s]))
    const base = (s, model) => ({ session: s.id, model, provider: s.provider_name || undefined })
    if (db.has('usage_ledger')) for (const l of db.all(`SELECT * FROM usage_ledger`)) {
      const s = sessions.get(l.session_id), t = [num(l.input_tokens), num(l.output_tokens), num(l.total_tokens)]
      if (!s || !t.some(Boolean)) continue
      add(all, s.id, t)
      const model = l.model?.trim() || modelOf(s.model_config_json)
      if (!(l.created_timestamp > 0) || l.cost_source === 'carried_forward' || !model) continue
      add(dated, s.id, t)
      out.push({ ...base(s, model), key: `goose:${s.id}:${l.id}`, ts: ctx.epoch(l.created_timestamp), inp: t[0], out: Math.max(t[1], t[2] - t[0]) })
    }
    for (const s of sessions.values()) {
      const model = modelOf(s.model_config_json), a = all[s.id] || [0, 0, 0], d = dated[s.id] || [0, 0, 0]
      const t = [s.accumulated_input_tokens ?? s.input_tokens, s.accumulated_output_tokens ?? s.output_tokens, s.accumulated_total_tokens ?? s.total_tokens]
        .map((x, i) => Math.max(num(x), a[i]) - d[i])
      if (model && t.some(Boolean)) out.push({ ...base(s, model), key: `goose:${s.id}:rest`, whole: 1, ts: ctx.epoch(s.created_at), inp: t[0], out: Math.max(t[1], t[2] - t[0]) })
    }
    return out
  }),
}]
