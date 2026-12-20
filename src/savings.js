import { readFileSync } from 'node:fs'
import { apiCost, lab, pretty, released } from './models.js'

const table = JSON.parse(readFileSync(new URL('./savings.json', import.meta.url)))
const KEYS = ['usd', 'inp', 'cr', 'cw', 'out']
const card = m => ({ n: pretty(m), lab: lab(m) })
const top = map => [...map].sort((a, b) => b[1] - a[1])[0]?.[0]
const total = (rows, k) => rows.reduce((s, r) => s + r[k], 0)

// Groups the tokens by model and day. `billed` is true where every token costs money, unlike a subscription.
export function collect(map, model, day, e, usd) {
  const billed = e.provider === 'openrouter', key = `${model} ${day} ${billed}`
  const g = map.get(key) || map.set(key, { model, day, billed, usd: 0, inp: 0, cr: 0, cw: 0, out: 0 }).get(key)
  for (const k of KEYS) g[k] += k === 'usd' ? usd : e[k]
}

function report(map, price) {
  const rows = new Map()
  let money = 0
  for (const g of map.values()) {
    const r = rows.get(g.model) || rows.set(g.model, { model: g.model, usd: 0, then: 0, now: 0, to: new Map() }).get(g.model)
    const got = price(g)
    if (g.billed) money += g.usd - got.now
    r.usd += g.usd; r.then += got.then; r.now += got.now
    if (got.to) r.to.set(got.to, (r.to.get(got.to) || 0) + g.usd - got.now)
  }
  const all = [...rows.values()]
  return { usd: total(all, 'usd'), then: total(all, 'then'), now: total(all, 'now'), money, date: table.date,
    rows: all.filter(r => r.usd - r.now >= 1).sort((a, b) => b.usd - b.now - a.usd + a.now).slice(0, 5).map(({ model, usd, then, now, to }) => ({ ...card(model), usd, then, now, to: top(to) })) }
}

// The same tokens on the cheapest model that modelfit finds not worse: one that existed on that day, and one of today.
export const otherModels = map => report(map, g => {
  let then = g.usd, now = g.usd, to
  for (const m of table.instead[g.model] || []) {
    const usd = apiCost(m, g)
    if (usd < now) { now = usd; to = pretty(m) }
    if (usd < then && released(m) <= Date.parse(g.day) / 1000) then = usd
  }
  return { then, now, to }
})

// The same tokens of the same model at the provider that cheaproute would rank first.
export const otherProviders = map => report(map, g => {
  let now = g.usd, to
  for (const [name, inp, cr, out] of table.endpoints[g.model] || []) {
    const usd = ((g.inp + g.cw) * inp + g.cr * cr + g.out * out) / 1e6
    if (usd < now) { now = usd; to = name }
  }
  return { then: now, now, to }
})
