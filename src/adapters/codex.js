import { basename, join } from 'node:path'

const tokens = u => {
  const cr = u.cached_input_tokens || 0, cw = u.cache_write_input_tokens || 0
  return { inp: Math.max((u.input_tokens || 0) - cr - cw, 0), cr, cw, out: u.output_tokens || 0 }
}

export default [{
  id: 'codex', name: 'Codex', v: 2, says: 1,
  find: ctx => ctx.roots('codex', ...['sessions', 'archived_sessions'].flatMap(d =>
    [ctx.env.CODEX_HOME && join(ctx.env.CODEX_HOME, d), '~/.codex/' + d])).flatMap(r => ctx.walk(r, /\.jsonl(\.zst)?$/)),
  *read(path, ctx) {
    const file = basename(path), fresh = new Map(), old = new Map(), calls = []
    let session = file, model, sub = 0, project, seen, right
    const base = () => ({ provider: 'openai', session, sub, project })
    for (const d of ctx.jsonl(path, '"token_usage_record"', '"token_count"', '"turn_context"', '"session_meta"', '"function_call"', '"custom_tool_call"', '"local_shell_call"', '"output_text"')) {
      const p = d.payload || {}, ts = ctx.epoch(d.timestamp)
      if (d.type === 'session_meta' && session === file) {
        session = p.id || file
        project = p.cwd
        sub = p.source?.subagent ? 1 : 0
      } else if (d.type === 'turn_context') {
        model = p.model || model
      } else if (d.type === 'response_item' && p.call_id && /_call$/.test(p.type)) {
        calls.push([p.call_id, p.name || 'shell', ts])
      } else if (d.type === 'response_item' && p.role === 'assistant' && Array.isArray(p.content)) {
        const said = ctx.says(p.content.map(c => c?.text))
        if (said != null) right |= said
      } else if (d.type === 'token_usage_record') {
        const key = 'x:' + (p.response_id || `${file}:${d.ordinal}`)
        fresh.set(key, { ...base(), key, ts, model: p.model || model || 'unknown', ...tokens(p.usage || {}), right })
        right = undefined
      } else if (d.type === 'event_msg' && p.type === 'token_count' && p.info) {
        const t = p.info.total_token_usage || {}, u = p.info.last_token_usage || {}
        const sig = [t.input_tokens, t.cached_input_tokens, t.output_tokens].join(':')
        if (sig === seen || !(u.input_tokens || u.output_tokens)) continue
        seen = sig
        // Older logs carry no response id. The running total is the same in every forked copy of the history.
        const key = `xt:${sig}:${u.input_tokens}:${u.output_tokens}`
        old.set(key, { ...base(), key, ts, model: model || 'unknown', ...tokens(u), right })
        right = undefined
      }
    }
    const start = Math.min(...[...fresh.values()].map(e => e.ts))
    const events = [...fresh.values(), ...[...old.values()].filter(e => !fresh.size || e.ts < start - 5)].sort((a, b) => a.ts - b.ts)
    let i = 0
    for (const [id, name, ts] of calls) {
      while (i < events.length - 1 && events[i + 1].ts <= ts) i++
      if (events[i]) (events[i].tools ||= []).push([id, name])
    }
    yield* events
  },
}]
