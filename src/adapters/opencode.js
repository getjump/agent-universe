import { basename, dirname, join } from 'node:path'

function event(d, id, session, extra, ctx) {
  const k = d.tokens
  if (d.role !== 'assistant' || !k) return null
  return {
    provider: d.providerID, model: d.modelID, ts: ctx.epoch(d.time?.created), inp: k.input, cr: k.cache?.read, cw: k.cache?.write,
    out: (k.output || 0) + (k.reasoning || 0), cost: d.cost, session, project: d.path?.cwd, ...extra, key: 'oc:' + id,
  }
}

// OpenCode and its forks: a SQLite file since 1.2, one JSON file per message before that.
const family = (id, name, dir, file) => ({
  id, name, v: 2, says: 1,
  find: ctx => ctx.roots(id, ctx.dataHome(dir)).flatMap(r => [...ctx.walk(r, file).filter(p => dirname(p) === r),
    ...ctx.walk(join(r, 'storage/message'), /\.json$/)]),
  read(path, ctx) {
    if (path.endsWith('.json')) {
      const d = ctx.json(path), e = d && event(d, d.id || basename(path, '.json'), d.sessionID, {}, ctx)
      return e ? [e] : []
    }
    return ctx.db(path, db => {
      const parents = new Map(db.all('SELECT id, parent_id p, directory d FROM session').map(s => [s.id, s]))
      const tools = new Map()
      for (const r of db.each(`SELECT message_id m, json_extract(data,'$.callID') c, json_extract(data,'$.tool') t FROM part
                               WHERE json_extract(data,'$.type')='tool'`)) tools.set(r.m, [...(tools.get(r.m) || []), [r.c, r.t]])
      const said = new Map()
      for (const r of db.each(`SELECT message_id m, json_extract(data,'$.text') t FROM part WHERE json_extract(data,'$.type')='text'`)) said.set(r.m, [...(said.get(r.m) || []), r.t])
      const out = []
      for (const r of db.each('SELECT id, session_id s, time_created t, data FROM message')) {
        const p = parents.get(r.s), e = event(JSON.parse(r.data), r.id, r.s, { sub: p?.p ? 1 : 0, tools: tools.get(r.id), right: ctx.says(said.get(r.id) || []) }, ctx)
        if (e) out.push({ ...e, ts: e.ts || ctx.epoch(r.t), project: e.project || p?.d })
      }
      return out
    })
  },
})

export default [
  family('opencode', 'OpenCode', 'opencode', /opencode[^\\/]*\.db$/),
  family('kilo', 'Kilo CLI', 'kilo', /kilo[^\\/]*\.db$/),
  family('mimocode', 'MiMo Code', 'mimocode', /mimocode[^\\/]*\.db$/),
]
