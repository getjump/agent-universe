import { readFileSync } from 'node:fs'

const LABS = [[/claude/, 'Anthropic'], [/gpt|codex|^o\d/, 'OpenAI'], [/deepseek/, 'DeepSeek'], [/gemini|gemma/, 'Google'], [/qwen|qwq/, 'Alibaba'],
  [/glm/, 'Z.ai'], [/kimi|moonshot/, 'Moonshot'], [/grok/, 'xAI'], [/muse|llama/, 'Meta'], [/mistral|devstral|codestral|magistral/, 'Mistral'],
  [/minimax/, 'MiniMax'], [/mimo/, 'Xiaomi'], [/hunyuan|^hy\d/, 'Tencent'], [/nova|ergo/, 'Amazon'], [/aion/, 'Aion'], [/jev/, 'Typesafe'],
  [/succ/, 'Succ'], [/composer|cursor/, 'Cursor'], [/nemotron/, 'NVIDIA'], [/command-|cohere/, 'Cohere'], [/step-/, 'StepFun'], [/ernie/, 'Baidu'],
  [/seed|doubao/, 'ByteDance'], [/granite/, 'IBM'], [/phi-|^mai-/, 'Microsoft'], [/laguna/, 'Poolside'], [/mercury/, 'Inception']]
const UPPER = { gpt: 'GPT', glm: 'GLM', deepseek: 'DeepSeek', minimax: 'MiniMax', mimo: 'MiMo', qwq: 'QwQ', oss: 'OSS', ai: 'AI' }

export function norm(name) {
  let m = String(name || 'unknown').split('/').pop().toLowerCase().replace(/[:@].*$/, '').replace(/\s+/g, '-')
  m = m.replace(/-20\d{6}$/, '').replace(/^(claude|gemini)(.*)-(minimal|low|medium|high|xhigh|max|thinking)$/, '$1$2')
  m = m.replace(/^claude-(\d)[-.](\d)-(opus|sonnet|haiku)/, 'claude-$3-$1.$2').replace(/^(claude-[a-z]+-\d)-(\d)$/, '$1.$2')
  return m.replace(/^e2ee-|-abliterated$|^obliteratus-/g, '').replace(/(v\d|k\d)-(\d)(?=-|$)/, '$1.$2')
}
export const pretty = m => m.replace(/^claude-/, '').split('-')
  .map(w => UPPER[w] || (/^v\d/.test(w) ? w.toUpperCase() : w[0]?.toUpperCase() + w.slice(1))).join(' ').replace(/^(GPT|GLM) /, '$1-')
export const lab = m => LABS.find(([re]) => re.test(m))?.[1] || null

const catalog = JSON.parse(readFileSync(new URL('./prices.json', import.meta.url)))
export const priceDate = catalog.date
const byModel = new Map(catalog.models.map(([id, released, ...p]) => [norm(id), { released, p: p.map(x => x / 1e6) }]))
export const priced = m => byModel.has(m)
export const released = m => byModel.get(m)?.released

export function apiCost(m, e) {
  const p = byModel.get(m)?.p
  return p ? e.inp * p[0] + e.cr * p[1] + e.cw * (p[2] || p[0]) + e.out * p[3] : 0
}
export const cacheSaving = (m, cr) => { const p = byModel.get(m)?.p; return p && p[1] ? cr * (p[0] - p[1]) : 0 }
