import { zstdDecompressSync } from 'node:zlib'
import { join } from 'node:path'

const n = x => Math.max(0, +x || 0)

// threads.db: one row per thread, data is JSON or zstd-compressed JSON.
// request_token_usage maps a request id to its usage; it can keep only the last request of a long agent loop,
// so whatever cumulative_token_usage has beyond the listed requests is emitted as one extra event.
export default [{
  id: 'zed', name: 'Zed', v: 1,
  find(ctx) {
    const local = ctx.env.LOCALAPPDATA && join(ctx.env.LOCALAPPDATA, 'Zed/threads/threads.db')
    return ctx.roots('zed', ctx.dataHome('zed/threads/threads.db'), ...ctx.appData('Zed/threads/threads.db'), local)
  },
  read: (path, ctx) => ctx.db(path, db => {
    const created = db.has('threads', 'created_at') ? 'created_at' : 'NULL'
    const out = []
    for (const r of db.all(`SELECT id, updated_at, ${created} created_at, data_type, data FROM threads`)) {
      let t
      try {
        const raw = Buffer.from(r.data)
        t = JSON.parse((r.data_type || '').toLowerCase() === 'zstd' ? zstdDecompressSync(raw).toString('utf8') : raw.toString('utf8'))
      } catch { continue }
      const m = t?.model
      if (t.imported || !m?.model) continue
      const ts = ctx.epoch(r.created_at || r.updated_at)
      const ev = (key, u) => ({
        key: `zed:${r.id}:${key}`, ts, session: r.id, model: m.model, provider: m.provider,
        inp: n(u.input_tokens), cr: n(u.cache_read_input_tokens), cw: n(u.cache_creation_input_tokens), out: n(u.output_tokens),
      })
      const reqs = t.request_token_usage || {}, sum = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
      for (const [id, u] of Object.entries(reqs)) {
        for (const k in sum) sum[k] += n(u?.[k])
        out.push(ev(id, u || {}))
      }
      const c = t.cumulative_token_usage
      if (c) {
        const rest = Object.fromEntries(Object.keys(sum).map(k => [k, Math.max(0, n(c[k]) - sum[k])]))
        if (Object.values(rest).some(Boolean)) out.push({ ...ev('rest', rest), whole: 1 })
      }
    }
    return out.filter(e => e.inp || e.cr || e.cw || e.out)
  }),
}]
