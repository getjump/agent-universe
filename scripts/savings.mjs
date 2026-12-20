// Writes src/savings.json: node scripts/savings.mjs <modelfit checkout> <cheaproute checkout>
// Run `modelfit refresh` first: its catalog holds the benchmarks.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { norm } from '../src/models.js'

const [fit, route] = process.argv.slice(2).map(p => resolve(p))
const load = (root, file) => import(pathToFileURL(join(root, 'src', file)))
const { neighbors, buildNorm } = await load(fit, 'search.js'), { catalogPath } = await load(fit, 'paths.js'), { rankEndpoints } = await load(route, 'router.js')
const prices = new Map(JSON.parse(readFileSync(new URL('../src/prices.json', import.meta.url))).models.map(([id, , ...p]) => [id, p]))

const AXES = ['aa.coding_agent', 'aa.frontiercode', 'aa.intelligence', 'tb41.accuracy', 'lb.coding', 'lb.long_agentic', 'vals.index']
const catalog = JSON.parse(readFileSync(catalogPath()))
// Every model at its best measured effort, so that nobody wins against a half-asleep rival.
for (const m of catalog.models) for (const a in m.axes) m.axes[a] = [{ ...m.axes[a].reduce((x, y) => y.v > x.v ? y : x), effort: null }]
const models = new Map(catalog.models.map(m => [m.id, m])), scale = buildNorm(catalog), value = (id, a) => models.get(id).axes[a][0].v
const spec = { require: { min_context: 200000, tools: true, providers: ['openrouter'] }, axes: Object.fromEntries(AXES.map(a => [a, 1])), effort: null }
const front = (list, keys) => list.filter(a => !list.some(b => b !== a && keys.every(k => k(b) <= k(a)) && (keys.some(k => k(b) < k(a)) || list.indexOf(b) < list.indexOf(a))))

const instead = {}
for (const id of prices.keys()) {
  if (!models.has(id)) continue
  const n = neighbors(catalog, id, spec, { norm: scale }), p = prices.get(id)
  const ok = n.cheaper_not_worse.filter(x => prices.get(x.id)?.[0] > 0 && prices.get(x.id)[1] > 0 && x.released && x.common_axes.length >= 3 && x.common_axes.every(a => value(x.id, a) >= value(id, a) * .85))
  const best = front(ok, [x => x.released, ...[0, 1, 3].map(i => x => prices.get(x.id)[i])]).map(x => norm(x.id)).sort()
  if (best.length && p[0] > 0) instead[norm(id)] = best
}

// `endpoints` are the providers worth a switch, `charged` is every price in use: it tells which provider a logged cost belongs to.
const endpoints = {}, charged = {}, ids = [...prices.keys()].filter(id => prices.get(id)[0] > 0)
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let id; id = ids.pop();) {
    const res = await fetch(`https://openrouter.ai/api/v1/models/${id}/endpoints`)
    if (!res.ok) { console.error(id, res.status); continue }
    const all = (await res.json()).data?.endpoints || []
    const rows = rankEndpoints(all, { requireTools: true, quantizations: ['fp8', 'mxfp8', 'int8', 'fp16', 'bf16', 'fp32', 'unknown'] })
    const best = front(rows, [x => x.prompt, x => x.cacheRead, x => x.completion])
    const line = (name, p) => JSON.stringify([name, ...p.map(v => +(v * 1e6).toPrecision(6))])
    if (rows.length < 2) continue
    endpoints[norm(id)] = best.map(x => JSON.parse(line(x.providerName, [x.prompt, x.cacheRead, x.completion])))
    charged[norm(id)] = [...new Set(all.map(({ provider_name: name, pricing: p }) => line(name, [p.prompt, p.input_cache_read ?? p.prompt, p.completion])))].sort().map(x => JSON.parse(x))
  }
}))
const sorted = o => Object.keys(o).sort().map(k => `${JSON.stringify(k)}: ${JSON.stringify(o[k])}`).join(',\n')
writeFileSync(new URL('../src/savings.json', import.meta.url), `{"date":"${new Date().toISOString().slice(0, 10)}","instead":{\n${sorted(instead)}},\n"endpoints":{\n${sorted(endpoints)}},\n"charged":{\n${sorted(charged)}}}\n`)
console.log(Object.keys(instead).length, 'models with a cheaper one that is not worse,', Object.keys(endpoints).length, 'models with several providers')
