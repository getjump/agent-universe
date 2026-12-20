import { isAbsolute, join } from 'node:path'

// Crush keeps one crush.db per project and lists them in projects.json.
// It stores no trustworthy token counts, only the cost of each root session, so each session is one event with cost.
export default [{
  id: 'crush', name: 'Crush', v: 1,
  find(ctx) {
    const regs = ctx.roots('crush', ctx.env.CRUSH_GLOBAL_DATA && join(ctx.env.CRUSH_GLOBAL_DATA, 'projects.json'),
      ctx.dataHome('crush', 'projects.json'), join(ctx.home, 'AppData/Local/crush/projects.json'))
    const dbs = regs.flatMap(r => (ctx.json(r)?.projects || []).map(p => {
      if (typeof p?.path !== 'string' || typeof p.data_dir !== 'string') return null
      return join(isAbsolute(p.data_dir) ? p.data_dir : join(p.path, p.data_dir), 'crush.db')
    }))
    return [...new Set(dbs.filter(p => p && ctx.exists(p)))]
  },
  read: (path, ctx) => ctx.db(path, db => {
    if (!db.has('sessions', 'cost')) return []
    const model = new Map()
    if (db.has('messages', 'model')) for (const m of db.all(`SELECT session_id s, model, provider FROM messages WHERE role='assistant' AND model IS NOT NULL ORDER BY created_at`)) model.set(m.s, m)
    return db.all(`SELECT id, cost, created_at c, updated_at u FROM sessions WHERE parent_session_id IS NULL AND cost > 0`).map(s => ({
      key: `crush:${s.id}`, ts: ctx.epoch(s.u || s.c), session: s.id, cost: s.cost, whole: 1,
      model: model.get(s.id)?.model || 'unknown', provider: model.get(s.id)?.provider,
    }))
  }),
}]
