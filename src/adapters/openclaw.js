import { statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'

const n = x => (typeof x === 'number' && x > 0 ? x : 0)
const DIRS = ['.openclaw', '.clawdbot', '.moltbot', '.moldbot']

// Keeps the model and provider announced by earlier events of one session.
function* scan(rows, ctx) {
  let session = null, cur = {}
  for (const { sid, ev, fallbackTs, windowModel } of rows) {
    if (sid !== session) { session = sid; cur = {} }
    if (ev.type === 'model_change') { cur = { model: ev.modelId || cur.model, provider: ev.provider || cur.provider }; continue }
    if (ev.type === 'custom' && ev.customType === 'model-snapshot') { cur = { model: ev.data?.modelId || cur.model, provider: ev.data?.provider || cur.provider }; continue }
    const m = ev.message
    if (ev.type !== 'message' || m?.role !== 'assistant' || !m.usage || m.api === 'openclaw-transcript') continue
    const model = m.model || cur.model || windowModel
    if (!model) continue
    if (m.model) cur.model = m.model
    if (m.provider) cur.provider = m.provider
    const u = m.usage, inp = n(u.input), out = n(u.output), cr = n(u.cacheRead), cw = n(u.cacheWrite)
    if (!inp && !out && !cr && !cw) continue
    // the key does not contain the session, so a forked or migrated copy of the same event counts once
    const key = ev.id ? `openclaw:${ev.id}:${m.timestamp ? `${m.timestamp}:` : ''}${inp}:${out}` : `openclaw:${sid}:${m.timestamp}:${inp}:${out}`
    const cost = u.cost?.total
    yield { key, ts: ctx.epoch(m.timestamp) ?? fallbackTs, provider: m.provider || cur.provider, model, inp, cr, cw, out, session: sid, ...(cost > 0 && { cost }) }
  }
}

export default [{
  id: 'openclaw', name: 'OpenClaw', v: 1,
  find: ctx => ctx.roots('openclaw', ...DIRS.map(d => join(ctx.home, d))).flatMap(r => [
    ...ctx.walk(join(r, 'agents'), /[\\/]agents[\\/][^\\/]+[\\/]agent[\\/]openclaw-agent\.sqlite$/),
    ...ctx.walk(join(r, 'agents'), /[\\/]agents[\\/][^\\/]+[\\/]sessions[\\/][^\\/]+\.jsonl(\.(deleted|reset)\.[^\\/]+)?$/),
  ]),
  *read(path, ctx) {
    if (path.endsWith('.sqlite')) {
      const rows = ctx.db(path, db => {
        if (!db.has('transcript_events')) return []
        const z = db.has('transcript_events', 'event_zstd')
        const w = db.has('session_windows', 'model')
        return db.all(`SELECT e.session_id sid, e.event_json j, ${z ? 'e.event_zstd' : 'NULL'} z, e.created_at at, ${w ? 's.model' : 'NULL'} model
          FROM transcript_events e ${w ? 'LEFT JOIN session_windows s ON s.session_id = e.session_id' : ''}
          ORDER BY e.session_id, e.seq`)
      })
      yield* scan(function* () {
        for (const r of rows) {
          let ev
          try { ev = JSON.parse(r.j ?? zstdDecompressSync(r.z).toString('utf8')) } catch { continue }
          yield { sid: r.sid, ev, fallbackTs: ctx.epoch(r.at), windowModel: r.model }
        }
      }(), ctx)
      return
    }
    const sid = basename(path).replace(/\.jsonl.*$/, ''), mtime = statSync(path).mtimeMs / 1000
    yield* scan(function* () {
      for (const ev of ctx.jsonl(path, '"usage"', '"model_change"', '"model-snapshot"')) yield { sid, ev, fallbackTs: mtime }
    }(), ctx)
  },
}]
