import { statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

const pick = (o, ...keys) => { for (const k of keys) if (o?.[k] != null && !isNaN(+o[k])) return Math.max(0, +o[k]) }

// <root>/projects/<project>/chats/<chatId>/chat-messages.json: assistant messages carry metadata.usage.
// chatId is an ISO time with ":" written as "-" in the time part.
export default [{
  id: 'codebuff', name: 'Codebuff', v: 1,
  find(ctx) {
    const roots = ['manicode', 'manicode-dev', 'manicode-staging'].map(d => join(ctx.home, '.config', d))
    return ctx.roots('codebuff', ctx.env.CODEBUFF_DATA_DIR, ...roots).flatMap(r => ctx.walk(join(r, 'projects'), /[\\/]chat-messages\.json$/))
  },
  *read(path, ctx) {
    const list = ctx.json(path), chat = basename(dirname(path))
    if (!Array.isArray(list)) return
    const session = `${basename(dirname(dirname(dirname(path))))}/${chat}`
    const chatTs = ctx.epoch(chat.replace(/T(\d\d)-(\d\d)-(\d\d)/, 'T$1:$2:$3'))
    for (const [i, m] of list.entries()) {
      if (!['ai', 'agent', 'assistant'].includes(m?.variant || m?.role)) continue
      const meta = m.metadata || {}, u = { ...meta.codebuff?.usage, ...meta.usage }
      const cached = pick(u, 'cacheReadInputTokens', 'cache_read_input_tokens') ?? pick(u.promptTokensDetails || u.prompt_tokens_details, 'cachedTokens', 'cached_tokens') ?? 0
      const cw = pick(u, 'cacheCreationInputTokens', 'cache_creation_input_tokens') ?? 0
      let inp = pick(u, 'inputTokens', 'input_tokens', 'promptTokens', 'prompt_tokens') ?? 0
      // OpenAI style prompt_tokens already contains the cached part
      if (pick(u, 'promptTokens', 'prompt_tokens') != null) inp = Math.max(0, inp - cached)
      const out = pick(u, 'outputTokens', 'output_tokens', 'completionTokens', 'completion_tokens') ?? 0
      if (!inp && !out && !cached && !cw) continue
      yield {
        key: m.id ? `codebuff:${m.id}` : `codebuff:${session}:${i}`,
        ts: ctx.epoch(m.timestamp || m.createdAt || meta.timestamp) ?? chatTs ?? statSync(path).mtimeMs / 1000,
        session, model: u.model || meta.model || 'codebuff-unknown', inp, cr: cached, cw, out,
      }
    }
  },
}]
