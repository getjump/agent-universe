import { charges } from './savings.js'
import { writer } from './store.js'

// Invented data for screenshots and for a look at the page without any logs of your own.
const MODELS = {
  'claude-code': [['claude-opus-4-8', 1, 6], ['claude-sonnet-5', 4, 9], ['claude-opus-5-5', 9, 12]], codex: [['gpt-5.4', 2, 6], ['gpt-5.6-sol', 6, 10], ['gpt-6.1-sol', 10, 12]],
  opencode: [['glm-5.2', 5, 9], ['deepseek-v4.1-flash', 9, 12]], gemini: [['gemini-3.1-pro-preview', 3, 8], ['gemini-4-neon', 8, 12]], pi: [['kimi-k3', 7, 12]], crush: [['qwen3.8-max-0902', 8, 10]],
}
const PROVIDER = { 'claude-code': 'anthropic', codex: 'openai', opencode: 'openrouter', gemini: 'google', pi: 'moonshot', crush: 'alibaba' }
const SHARE = { 'claude-code': .42, codex: .27, opencode: .14, gemini: .09, pi: .05, crush: .03 }
const TOOLS = ['bash', 'bash', 'bash', 'bash', 'read', 'read', 'read', 'grep', 'edit', 'edit', 'write', 'web_search']

export function fillDemo(db, year) {
  let seed = 20260
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, pick = a => a[rnd() * a.length | 0], rows = new Map(Object.keys(SHARE).map(a => [a, []]))
  const shift = new Date(Date.UTC(year, 5, 1)).getTimezoneOffset() * 60
  for (let d = 12; d < 350; d++) {
    const date = new Date(Date.UTC(year, 0, 1 + d)), weekend = [0, 6].includes(date.getUTCDay()), month = d / 30.4, night = rnd() < .16
    if (rnd() < (weekend ? .55 : .14) || (d > 205 && d < 219)) continue
    const heat = (.25 + month / 6) * (rnd() < .06 ? 3.4 : .5 + rnd())
    for (const [agent, share] of Object.entries(SHARE)) {
      const live = MODELS[agent].filter(([, a, b]) => month + 1 >= a && month < b)
      if (!live.length || rnd() > .35 + share) continue
      for (let s = 0, n = 1 + rnd() * 3 * heat | 0; s < n; s++) {
        const session = `demo-${agent}-${d}-${s}`, model = pick(live)[0], sub = agent === 'claude-code' && month > 5 && rnd() < .4 ? 1 : 0
        let t = date.getTime() / 1000 + shift + (night ? 20 + rnd() * 7 : 9 + rnd() * rnd() * 13) * 3600, context = 14e3
        for (let i = 0, k = 12 + rnd() * 70 * heat * (share + .5) | 0; i < k; i++) {
          const out = 120 + rnd() ** 5 * 9000 | 0, fresh = 400 + rnd() * 2600 | 0
          const use = { inp: fresh, cr: context | 0, cw: 0, out }, offers = PROVIDER[agent] === 'openrouter' ? charges(model, use) : []
          rows.get(agent).push({ key: `demo:${session}:${i}`, ts: t, provider: PROVIDER[agent], model, inp: fresh, cr: context | 0, cw: agent === 'claude-code' ? fresh * 2 : 0, out, session, sub,
            project: 'demo-' + (d % 11), cost: offers[(d + s) % (offers.length >> 1)], tools: [[`${session}:${i}`, pick(TOOLS)]], right: rnd() < .0016 * (month < 8 ? 2.4 : .3) ? 1 : 0 })
          context = context > 17e4 ? 3e4 : context + fresh + out
          t += 8 + rnd() * 90
        }
      }
    }
  }
  const write = writer(db)
  for (const [agent, list] of rows) write(agent, list)
  return { plans: [
    { name: 'Claude Max', match: { channel: 'claude' }, paid: [{ from: `${year}-05-01`, to: `${year}-12-31`, usd: 800 }], note: { en: 'Invented charges: 8 months at $100', ru: 'Выдуманные списания: 8 месяцев по $100' } },
    { name: 'ChatGPT Plus', match: { channel: 'chatgpt' }, paid: [{ from: `${year}-03-01`, to: `${year}-12-31`, usd: 200 }], note: { en: 'Invented charges: 10 months at $20', ru: 'Выдуманные списания: 10 месяцев по $20' } }] }
}
