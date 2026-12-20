import { basename, join } from 'node:path'

// Minimal protobuf reader: field number -> list of values (Number for varints, Buffer for nested messages and strings).
export function fields(b) {
  const out = {}
  let i = 0
  const varint = () => {
    let r = 0n, s = 0n, c
    do { c = b[i++]; r |= BigInt(c & 127) << s; s += 7n } while (c > 127 && i < b.length)
    return r
  }
  while (i < b.length) {
    const tag = Number(varint()), wire = tag & 7
    let v
    if (wire === 0) v = Number(varint())
    else if (wire === 2) { const n = Number(varint()); v = b.subarray(i, i += n) }
    else if (wire === 1) v = b.subarray(i, i += 8)
    else if (wire === 5) v = b.subarray(i, i += 4)
    else break
    ;(out[tag >>> 3] ||= []).push(v)
  }
  return out
}
const msg = (f, n) => Buffer.isBuffer(f?.[n]?.[0]) || f?.[n]?.[0] instanceof Uint8Array ? fields(f[n][0]) : null
const str = (f, n) => f?.[n]?.[0] instanceof Uint8Array ? Buffer.from(f[n][0]).toString('utf8') : ''
const num = (f, n) => typeof f?.[n]?.[0] === 'number' ? f[n][0] : 0
const stamp = f => f && num(f, 1) ? num(f, 1) + num(f, 2) / 1e9 : null

const adapter = (id, name, dir) => ({
  id, name, v: 1,
  find: ctx => ctx.roots(id, join(ctx.env.GEMINI_CLI_HOME || '~/.gemini', dir, 'conversations')).flatMap(r => ctx.walk(r, /\.db$/)),
  read: (path, ctx) => ctx.db(path, db => {
    if (!db.has('gen_metadata')) return []
    const session = basename(path, '.db'), byId = new Map(), byIdx = new Map()
    const meta = fields(db.all('SELECT data FROM trajectory_metadata_blob LIMIT 1')[0]?.data || Buffer.alloc(0))
    const created = stamp(msg(meta, 2)), uri = str(msg(meta, 1), 1)
    // Since 1.1.18 the generation row has no time of its own, the matching step has.
    for (const r of db.each('SELECT metadata m FROM steps WHERE step_type=15 AND metadata IS NOT NULL')) {
      const f = fields(r.m), t = stamp(msg(f, 1))
      if (!t) continue
      byId.set(str(msg(f, 9), 11), t)
      byIdx.set(num(msg(f, 20), 3), t)
    }
    const rows = db.all('SELECT idx, data FROM gen_metadata ORDER BY idx').map(r => ({ idx: r.idx, m: msg(fields(r.data), 1) })).filter(r => r.m)
    // Some turns name only the display label, so learn label -> model from the other turns.
    const labels = new Map(rows.filter(r => str(r.m, 19)).map(r => [str(r.m, 21), str(r.m, 19)]))
    return rows.flatMap(({ idx, m }) => {
      const u = msg(m, 4)
      if (!u || !(num(u, 2) || num(u, 3) || num(u, 5))) return []
      const rid = str(u, 11)
      return [{
        key: 'ag:' + (rid || `${session}:${idx}`), provider: 'google', model: str(m, 19) || labels.get(str(m, 21)) || str(m, 21) || 'unknown',
        ts: stamp(msg(msg(m, 9), 4)) || byId.get(rid) || byIdx.get(idx) || created,
        inp: num(u, 2), out: num(u, 3), cw: num(u, 4), cr: num(u, 5), session,
        project: uri.startsWith('file://') ? decodeURIComponent(uri.slice(7)) : undefined,
      }]
    })
  }),
})

export default [
  adapter('antigravity', 'Antigravity CLI', 'antigravity-cli'),
  adapter('antigravity-ide', 'Antigravity IDE', 'antigravity'),
]
