import { readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

// VS Code globalStorage: tasks/<taskId>/ui_messages.json holds one "api_req_started" entry per request,
// its text is a JSON string with tokensIn, tokensOut, cacheReads, cacheWrites, cost.
// Roo and Kilo Code store tokensIn WITH the cache buckets from 2025-11-02 (before that only for OpenAI-protocol rows);
// Cline always keeps the three buckets apart.
const GROSS_FROM_MS = 1762041600000

function lastModel(dir) {
  try {
    const text = readFileSync(join(dir, 'api_conversation_history.json'), 'utf8')
    return [...text.matchAll(/<model>([^<\\]+)<\/model>/g)].pop()?.[1].trim()
  } catch {}
}

function family(id, name, ext, gross) {
  return {
    id, name, v: 1,
    find: ctx => ctx.roots(id, ...ctx.vscode(ext).map(d => join(d, 'tasks'))).flatMap(r => ctx.walk(r, /[\\/]ui_messages\.json$/)),
    *read(path, ctx) {
      const task = basename(dirname(path)), list = ctx.json(path)
      if (!Array.isArray(list)) return
      let fallback
      for (const e of list) {
        if (e?.type !== 'say' || e.say !== 'api_req_started') continue
        let p
        try { p = JSON.parse(e.text) } catch { continue }
        const ts = ctx.epoch(e.ts)
        if (!ts) continue
        const n = x => Math.max(0, +x || 0), cr = n(p.cacheReads), cw = n(p.cacheWrites)
        let inp = n(p.tokensIn)
        if (gross && (ts * 1000 >= GROSS_FROM_MS || /openai$/i.test(p.apiProtocol || ''))) inp = Math.max(0, inp - cr - cw)
        if (!inp && !cr && !cw && !n(p.tokensOut)) continue
        fallback ??= lastModel(dirname(path)) || 'unknown'
        yield {
          key: `${id}:${task}:${e.ts}`, ts, session: task, inp, cr, cw, out: n(p.tokensOut),
          model: e.modelInfo?.modelId?.trim() || fallback, provider: e.modelInfo?.providerId || undefined,
          cost: p.cost > 0 ? +p.cost : undefined,
        }
      }
    },
  }
}

export default [
  family('cline', 'Cline', 'saoudrizwan.claude-dev', false),
  family('roo', 'Roo Code', 'rooveterinaryinc.roo-cline', true),
  family('kilo-vscode', 'Kilo Code', 'kilocode.kilo-code', true),
]
