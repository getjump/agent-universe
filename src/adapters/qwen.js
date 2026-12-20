import { basename, dirname, join } from 'node:path'

const n = x => (typeof x === 'number' && x > 0 ? x : 0)

export default [{
  id: 'qwen', name: 'Qwen Code', v: 1,
  find: ctx => ctx.roots('qwen', join(ctx.home, '.qwen')).flatMap(r => ctx.walk(join(r, 'projects'), /[\\/]chats[\\/][^\\/]+\.jsonl$/)),
  *read(path, ctx) {
    const fallback = `${basename(dirname(dirname(path)))}-${basename(path, '.jsonl')}`
    let idx = 0
    for (const l of ctx.jsonl(path, '"usageMetadata"')) {
      const u = l.usageMetadata
      if (l.type !== 'assistant' || !u) continue
      const sid = l.sessionId || fallback
      const key = `qwen:${sid}:${l.uuid ?? idx}`
      idx++
      const p = n(u.promptTokenCount), c = n(u.candidatesTokenCount), th = n(u.thoughtsTokenCount), cr = n(u.cachedContentTokenCount)
      // OpenAI-style providers count thoughts inside candidates; the Gemini API adds them on top.
      // The recorded total tells them apart (0 means the provider sent none).
      const inside = th > 0 && (u.totalTokenCount === 0 ? c > 0 : u.totalTokenCount > 0 && u.totalTokenCount === p + c)
      const out = inside ? c : c + th
      const inp = cr <= p ? p - cr : p
      if (!inp && !cr && !out) continue
      yield { key, ts: ctx.epoch(l.timestamp), provider: 'qwen', model: l.model || 'unknown', inp, cr, out, session: sid, project: l.cwd }
    }
  },
}]
