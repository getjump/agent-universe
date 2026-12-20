import { nameOf } from './adapters/index.js'
import { collect, otherModels, otherProviders, samePrice } from './savings.js'
import { apiCost, cacheSaving, lab, norm, pretty, priceDate, priced, released } from './models.js'

const bump = (map, k, v = 1) => map.set(k, (map.get(k) || 0) + v)
const top = map => [...map].sort((a, b) => b[1] - a[1])
const sum = it => { let s = 0; for (const v of it) s += v; return s }

function channel(agent, provider) {
  if (agent === 'claude-code') return 'claude'
  if (agent === 'codex' || provider === 'openai-codex' || provider === 'openai') return 'chatgpt'
  return provider || agent
}

export function years(db, clock) {
  return [...new Set(db.prepare("SELECT DISTINCT date(ts,'unixepoch') d, ts FROM events GROUP BY 1").all().map(r => clock.local(r.ts).year))].sort()
}

export function aggregate(db, { year, clock, plans = [] }) {
  const agents = new Map(), models = new Map(), days = new Map(), channels = new Map(), hours = Array(24).fill(0)
  const week = Array.from({ length: 7 }, () => Array(24).fill(0)), months = Array.from({ length: 12 }, () => new Map())
  const t = { tok: 0, out: 0, cr: 0, calls: 0, sub: 0, aux: 0, est: 0, usd: 0, saved: 0, right: 0, unpriced: 0 }
  // What the insight detectors need, collected in the same pass.
  // modelfit changes the settings of omp and OpenCode, cheaproute also works in Hermes. For everyone else only subagents are compared.
  const fit = { own: new Map(), subs: new Map(), ownBy: new Map(), subsBy: new Map() }, router = { tok: 0, cached: 0, paid: 0, groups: new Map() }
  const x = { run: null, marathon: null, live: new Map(), parallel: { n: 0 }, sessions: new Map(), dayUsd: new Map(), subs: new Map(), projects: new Map(), dayHours: new Map(),
    night: new Map(), right: new Map(), longest: { out: 0 }, weekdays: Array(7).fill(0), people: 0, checked: 0, nightCalls: 0, zones: clock.offsets }
  const from = Date.UTC(year, 0, 1) / 1000 - 86400, to = Date.UTC(year + 1, 0, 1) / 1000 + 86400

  plans = plans.map(p => ({ ...p, value: 0, paid: p.paid.filter(w => w.from <= `${year}-12-31` && w.to >= `${year}-01-01`) })).filter(p => p.paid.length)
  for (const e of db.prepare('SELECT * FROM events WHERE ts BETWEEN ? AND ? ORDER BY ts').iterate(from, to)) {
    const l = clock.local(e.ts)
    if (l.year !== year) continue
    const m = norm(e.model), tok = e.inp + e.cr + e.cw + e.out
    const usd = e.cost == null || (e.cost === 0 && /anthropic|openai/.test(e.provider || '')) ? apiCost(m, e) : e.cost
    const a = agents.get(e.agent) || agents.set(e.agent, { tok: 0, out: 0, calls: 0, sub: 0, whole: 0, models: new Map(), days: new Set(), sessions: new Set(), first: l.day, last: l.day }).get(e.agent)
    a.tok += tok; a.out += e.out; a.days.add(l.day); a.last = l.day > a.last ? l.day : a.last; a.first = l.day < a.first ? l.day : a.first
    bump(a.models, m, tok)
    const d = days.get(l.day) || days.set(l.day, new Map()).get(l.day)
    bump(d, e.agent, tok)
    bump(x.dayUsd, l.day, usd)
    const mm = models.get(m) || models.set(m, { tok: 0, calls: 0, agents: new Map(), first: e.ts, firstDay: l.day }).get(m)
    mm.tok += tok; bump(mm.agents, e.agent, tok)
    bump(months[l.month], m, tok)
    t.tok += tok; t.out += e.out; t.cr += e.cr; t.usd += usd; t.saved += cacheSaving(m, e.cr); t.est += e.est ? tok : 0; t.unpriced += e.cost == null && !priced(m) ? tok : 0
    if (e.provider === 'openrouter' && /^(omp|opencode|hermes)$/.test(e.agent)) { router.tok += tok; router.cached += e.cr; router.paid += usd; if (samePrice(m, e)) collect(router.groups, m, '', e, usd) }
    if (/^(omp|opencode)$/.test(e.agent)) { collect(fit.own, m, l.day, e, usd); bump(fit.ownBy, e.agent, tok) }
    else if (e.sub && !e.aux && !e.est) { collect(fit.subs, m, l.day, e, usd); bump(fit.subsBy, e.agent, tok) }
    const ck = channel(e.agent, e.provider), c = channels.get(ck) || channels.set(ck, { tok: 0, usd: 0 }).get(ck)
    c.tok += tok; c.usd += usd
    for (const p of plans) if (planMatch(p, e, ck) && p.paid.some(w => l.day >= w.from && l.day <= w.to)) p.value += usd
    if (e.whole && !e.est) a.whole = 1
    if (e.est) continue
    if (!e.sub) a.sessions.add(e.session)
    mm.calls++
    if (e.whole) continue

    const h = Math.floor(l.hour)
    a.calls++; a.sub += e.sub; t.calls++; t.sub += e.sub; t.aux += e.aux
    hours[h]++; week[l.wd][h]++
    if (e.aux) continue
    x.weekdays[l.wd]++
    x.dayHours.set(l.day, (x.dayHours.get(l.day) || 0) | 1 << h)
    if (e.right != null) x.checked++
    if (e.right) { t.right++; bump(x.right, m) }
    if (e.out > x.longest.out) x.longest = { out: e.out, model: m, day: l.day }
    if (e.project) bump(x.projects, e.project, tok)
    const s = x.sessions.get(e.session) || x.sessions.set(e.session, { tok: 0, calls: 0, start: e.ts, agent: e.agent, day: l.day, sub: e.sub }).get(e.session)
    s.tok += tok; s.calls++; s.end = e.ts
    x.live.set(e.session, e.ts)
    if (x.live.size > x.parallel.n) {
      for (const [k, v] of x.live) if (v < e.ts - 300) x.live.delete(k)
      if (x.live.size > x.parallel.n) x.parallel = { n: x.live.size, day: l.day, hour: l.hour }
    }
    if (e.sub) { (x.subs.get(l.day) || x.subs.set(l.day, new Set()).get(l.day)).add(e.session); continue }
    x.people++
    if (l.hour < 5) { x.nightCalls++; bump(x.night, l.day) }
    if (!x.run || e.ts - x.run.end > 1800) x.run = { start: e.ts, day: l.day, calls: 0 }
    x.run.end = e.ts; x.run.calls++
    if (!x.marathon || x.run.end - x.run.start > x.marathon.end - x.marathon.start) x.marathon = x.run
  }

  const active = [...days].filter(([, v]) => sum(v.values()) > 0).map(([d]) => d).sort()
  if (!active.length) return null
  const gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)
  let cur = 1, streak = { n: 1, end: active[0] }, silence = { n: 0 }
  for (let i = 1; i < active.length; i++) {
    const g = gap(active[i - 1], active[i])
    cur = g === 1 ? cur + 1 : 1
    if (cur > streak.n) streak = { n: cur, end: active[i] }
    if (g - 1 > silence.n) silence = { n: g - 1, from: active[i - 1], to: active[i] }
  }
  const dayTok = d => sum(days.get(d).values()), big = active.reduce((a, b) => dayTok(b) > dayTok(a) ? b : a)
  const real = [...models].filter(([m, v]) => v.tok > 0 && !/^(default|unknown|auto)$/.test(m)).sort((a, b) => b[1].tok - a[1].tok)
  const card = m => ({ n: pretty(m), lab: lab(m) })
  const names = by => top(by).map(([id]) => nameOf(id)), own = otherModels(fit.own)
  const fits = own.usd >= 5 ? { ...own, by: names(fit.ownBy) } : { ...otherModels(fit.subs), by: names(fit.subsBy), subs: 1 }
  const data = {
    year, built: new Date().toISOString().slice(0, 10), priceDate,
    total: t.tok, out: t.out, cached: t.cr, calls: t.calls, subcalls: t.sub, aux: t.aux, estimated: t.est, unpriced: t.unpriced, usd: t.usd,
    nmodels: real.length, nlabs: new Set(real.map(([m]) => lab(m)).filter(Boolean)).size,
    activeDays: active.length, streak, big: { day: big, tok: dayTok(big), by: Object.fromEntries(days.get(big)) }, hours, week,
    agents: [...agents].sort((a, b) => b[1].tok - a[1].tok || b[1].calls - a[1].calls).map(([id, a]) => ({
      id, name: nameOf(id), tok: a.tok, calls: a.calls, out: a.out, sub: a.sub, whole: a.whole, first: a.first, last: a.last, days: a.days.size,
      sessions: a.sessions.size, models: top(a.models).filter(([, v]) => v).slice(0, 5).map(([m, tok]) => ({ ...card(m), tok })),
    })),
    names: real.map(([m]) => pretty(m)),
    models: real.slice(0, 12).map(([m, v]) => ({ ...card(m), tok: v.tok, calls: v.calls, agents: Object.fromEntries(v.agents) })),
    days: Object.fromEntries(active.map(d => [d, Object.fromEntries(days.get(d))])),
    plans: plans.filter(p => p.value > 0).map(p => ({ name: p.name, note: p.note, value: p.value, paid: sum(p.paid.map(w => w.usd)) })),
    savings: {
      models: fits.rows.length ? fits : null,
      providers: router.tok > 1e7 ? { tok: router.tok, cached: router.cached, paid: router.paid, ...otherProviders(router.groups) } : null,
    },
    channels: top(new Map([...channels].map(([k, c]) => [k, c.usd]))).filter(([k, u]) => u >= 1 || channels.get(k).tok > t.tok / 1000)
      .map(([id, usd]) => ({ id, usd, tok: channels.get(id).tok, plan: plans.some(p => p.value > 0 && p.match?.channel === id) })),
  }
  return { data, raw: { ...x, t, months, models, real, active, silence, released } }
}

function planMatch(p, e, ch) {
  const m = p.match || {}
  return (!m.channel || m.channel === ch) && (!m.agent || m.agent === e.agent) && (!m.provider || m.provider === e.provider)
}
