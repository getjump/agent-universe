import { basename, join } from 'node:path'

const RIGHT = /you(?:'|’)re (?:absolutely|completely|totally) right/i

export function claudeEvent(d, { agent = 'claude-code', session, ts } = {}, ctx) {
  const m = d.message || {}, u = m.usage, t = ctx.epoch(d.timestamp || ts)
  if (d.type !== 'assistant' || !u || !m.model || m.model === '<synthetic>' || !t) return null
  const body = Array.isArray(m.content) ? m.content : []
  return {
    agent, key: 'c:' + (m.id || d.requestId || d.uuid), provider: 'anthropic', model: m.model, ts: t,
    inp: u.input_tokens, cr: u.cache_read_input_tokens, cw: u.cache_creation_input_tokens, out: u.output_tokens,
    // Subagents carry the session id of their parent, so the agent id is added to tell them apart.
    session: (d.sessionId || session) + (d.isSidechain ? '/' + (d.agentId || session) : ''), sub: d.isSidechain ? 1 : 0, project: d.cwd,
    tools: body.filter(b => b?.type === 'tool_use').map(b => [b.id, b.name]),
    right: body.some(b => b?.type === 'text' && RIGHT.test(b.text)) ? 1 : 0,
  }
}

// One response spans several lines, one per content block, and each repeats the usage.
function merge(map, e) {
  const p = map.get(e.key)
  if (!p) return map.set(e.key, e)
  if ((e.out || 0) > (p.out || 0)) for (const k of ['inp', 'cr', 'cw', 'out']) p[k] = e[k]
  p.right ||= e.right
  p.tools.push(...e.tools)
}

export default [{
  id: 'claude-code', name: 'Claude Code', v: 1,
  find: ctx => ctx.roots('claude-code', ctx.env.CLAUDE_CONFIG_DIR && join(ctx.env.CLAUDE_CONFIG_DIR, 'projects'),
    '~/.claude/projects', '~/.config/claude/projects').flatMap(r => ctx.walk(r, /\.jsonl(\.zst)?$/)),
  *read(path, ctx) {
    const session = basename(path).split('.')[0], best = new Map()
    for (const d of ctx.jsonl(path, '"usage"')) {
      const e = claudeEvent(d, { session }, ctx)
      if (e) merge(best, e)
    }
    yield* best.values()
  },
}, {
  id: 'conductor', name: 'Conductor', v: 1,
  find: ctx => ctx.appData('com.conductor.app/conductor.db').filter(ctx.exists),
  read: (path, ctx) => ctx.db(path, db => {
    const best = new Map()
    for (const r of db.each(`SELECT session_id s, coalesce(sent_at,created_at) t, content c FROM session_messages
                             WHERE role='assistant' AND content LIKE '%"usage"%'`)) {
      let d
      try { d = JSON.parse(r.c) } catch { continue }
      const e = claudeEvent(d, { session: r.s, ts: r.t }, ctx)
      if (e) merge(best, e)
    }
    return [...best.values()]
  }),
}]
