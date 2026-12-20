import { basename, dirname, join, relative } from 'node:path'

// Pi and its forks share one session format: JSONL entries with message.usage.
function family(id, name, prefix, dirs) {
  return {
    id, name, v: 4, says: 1,
    find: ctx => ctx.roots(id, ...dirs(ctx)).flatMap(r => ctx.walk(r, /\.jsonl$/)),
    *read(path, ctx) {
      // A nested file belongs to a subagent: <project>/<session>/<Agent>.jsonl next to <project>/<session>.jsonl.
      const sub = ctx.exists(dirname(path) + '.jsonl') || /[\\/]\d{4}-\d\d-\d\dT[^\\/]+[\\/][^\\/]+\.jsonl$/.test(path) ? 1 : 0
      let project
      for (const d of ctx.jsonl(path, '"usage"', '"type":"session"')) {
        if (d.type === 'session') { project = d.cwd; continue }
        const m = d.type === 'model_usage' ? d : d.message || {}, u = m.usage
        const ts = ctx.epoch(m.timestamp || d.timestamp)
        if (!u || !ts || !m.model || (m !== d && m.role !== 'assistant')) continue
        const body = Array.isArray(m.content) ? m.content : []
        const inp = u.input || 0, cr = u.cacheRead || 0, out = u.output || 0
        yield {
          key: `${prefix}:${Math.round(ts * 1000)}:${m.model}:${inp}:${cr}:${out}`,
          provider: m.provider, model: m.model, ts, inp, cr, cw: u.cacheWrite, out, cost: u.cost?.total,
          session: path, sub, project, aux: m === d ? 1 : 0, via: m.upstreamProvider,
          tools: body.filter(b => b?.type === 'toolCall').map(b => [b.id, b.name]),
          right: ctx.says(body.map(b => b?.type === 'text' && b.text)),
        }
      }
    },
  }
}

const env = (name, sub = 'sessions') => ctx => ctx.env[name] && join(ctx.env[name], sub)

export default [
  family('pi', 'Pi', 'p', c => [env('PI_CODING_AGENT_DIR')(c), '~/.pi/agent/sessions']),
  family('omp', 'omp', 'o', () => ['~/.omp/agent/sessions']),
  family('senpi', 'Senpi', 'sp', c => [env('SENPI_CODING_AGENT_DIR')(c), '~/.senpi/agent/sessions', '~/.omo/agent/sessions']),
  family('gjc', 'gajae-code', 'gj', c => [env('GJC_CODING_AGENT_DIR')(c), '~/.gjc/agent/sessions']),
  family('kimchi', 'Kimchi', 'kc', c => [env('KIMCHI_CODING_AGENT_DIR')(c), '~/.config/kimchi/harness/sessions']),
  {
    // omp also keeps a statistics database that outlives deleted session files. Its service calls have a purpose, answers have none.
    id: 'omp-stats', name: 'omp', v: 2,
    find: ctx => ctx.roots('omp-stats', '~/.omp/stats.db'),
    read: (path, ctx) => ctx.db(path, db => db.all(`SELECT provider,model,timestamp t,input_tokens inp,cache_read_tokens cr,
      cache_write_tokens cw,output_tokens "out",session_file session,agent_type!='main' sub,cost_total cost,${db.has('messages', 'purpose') ? 'purpose IS NOT NULL' : '0'} aux FROM messages`)
      .map(({ t, ...r }) => ({ ...r, agent: 'omp', ts: ctx.epoch(t), key: `o:${t}:${r.model}:${r.inp}:${r.cr}:${r.out}` }))),
  },
]
