import { nameOf } from './adapters/index.js'
import { pretty } from './models.js'
import { RIGHT } from './phrase.js'

const top = map => [...map].sort((a, b) => b[1] - a[1])
const sum = a => a.reduce((s, v) => s + v, 0)
const only = words => new RegExp(`^(${words})$`)
const SHELL = 'bash|shell|exec|exec_command|shell_command|local_shell|run_shell_command|run_terminal_cmd', EDIT = 'edit|write|apply_patch|multiedit|write_file|str_replace|replace', READ = 'read|read_file|view|grep|glob|ls|search|list_dir'
// Only names that coding agents ship with are shown. Any other name comes from a connector or a script of the user and can tell about health, money or mail.
const BUILT_IN = only(`${SHELL}|${EDIT}|${READ}|find|list_directory|read_many_files|eval|js|python|notebookedit|write_stdin|web_?search|web_?fetch|fetch|google_web_search|todo|todo_?write|todo_?read|update_plan|task|agent|subagent|spawn_agent|wait|wait_agent|send_?message|sleep|monitor|skill|toolsearch`)
const WAR_AND_PEACE = 780e3 // tokens in an English translation, about 587 thousand words

// Each detector returns null when the pattern is not there. `score` orders the findings: the stranger, the higher.
// The words live in web/lang/*.json under finds.<id> and get their numbers from `vars`.
const detectors = {
  marathon({ marathon: m }) {
    const hours = m ? Math.round((m.end - m.start) / 3600) : 0
    return hours < 6 ? null : { score: 50 + Math.min(45, hours), view: 'ring', vars: { day: m.day, hours, calls: m.calls } }
  },
  nonstop({ dayHours }) {
    const full = [...dayHours].filter(([, h]) => h === 0xffffff).map(([d]) => d)
    return !full.length ? null : { score: 60 + Math.min(30, full.length * 4), view: 'ring', vars: { days: full.length, day: full.at(-1) } }
  },
  parallel: ({ parallel: p }) => p.n < 4 ? null : { score: 45 + Math.min(50, p.n / 2), view: 'system', vars: p },
  army({ subs }) {
    const [day, s] = [...subs].sort((a, b) => b[1].size - a[1].size)[0] || []
    return !day || s.size < 20 ? null : { score: 40 + Math.min(45, s.size / 12), view: 'system', vars: { day, n: s.size } }
  },
  night({ night, nightCalls, people }) {
    const share = nightCalls / people, [day, n] = top(night)[0] || []
    return !day || share < .06 ? null : { score: 35 + share * 180, view: 'ring', vars: { share, day, n } }
  },
  earlyAdopter({ models, released }) {
    const list = [...models].filter(([, v]) => v.tok > 1e5 && v.calls > 20).map(([m, v]) => ({ m, v, h: (v.first - released(m)) / 3600 })).filter(x => x.h >= 0 && x.h < 72)
    if (!list.length) return null
    const b = list.sort((a, b) => b.v.tok - a.v.tok)[0]
    return { score: 58 + Math.min(25, list.length * 3), view: 'moon', more: list.length > 1, vars: { hours: Math.max(1, Math.round(b.h)), model: pretty(b.m), others: list.length - 1 } }
  },
  switches({ months }) {
    const line = months.map((m, month) => ({ month, m: top(m).find(([, v]) => v > 0)?.[0] })).filter(x => x.m), runs = line.filter((x, j) => !j || x.m !== line[j - 1].m)
    return runs.length < 3 ? null : { score: 40 + runs.length * 5, view: 'moon', vars: { n: runs.length - 1, list: runs.slice(-5).map(r => ({ model: pretty(r.m), month: r.month })) } }
  },
  flings({ models }) {
    const once = [...models].filter(([m, v]) => v.calls > 0 && v.calls <= 3 && v.tok > 0 && !/unknown|default/.test(m))
    return once.length < 4 ? null : { score: 38 + once.length, view: 'system', vars: { n: once.length, list: once.slice(0, 4).map(([m]) => pretty(m)) } }
  },
  cache: ({ t }) => t.saved < 20 ? null : { score: 42 + Math.min(40, Math.log10(t.saved) * 8), view: 'star', vars: { usd: t.saved, share: t.cr / t.tok } },
  books({ t }) {
    const n = Math.round(t.out / WAR_AND_PEACE)
    return n < 2 ? null : { score: 44 + Math.min(20, Math.log10(n) * 9), view: 'star', vars: { n, out: t.out } }
  },
  tools(_, db, span) {
    const rows = db.prepare('SELECT lower(name) name, count(*) n FROM tools WHERE ts BETWEEN ? AND ? GROUP BY 1 ORDER BY 2 DESC').all(...span), n = sum(rows.map(r => r.n))
    const kind = re => sum(rows.filter(r => re.test(r.name)).map(r => r.n))
    const shell = kind(only(SHELL)), edit = kind(only(EDIT))
    if (n < 500 || !shell || !edit) return null
    return { score: 52, view: 'system', vars: { n, shell: shell / n, reads: kind(only(READ)) / edit }, series: rows.filter(r => BUILT_IN.test(r.name)).slice(0, 5).map(r => [r.name, r.n]) }
  },
  right({ t, right, checked }) {
    if (t.right === 0 && checked > 5e3) return { id: 'rightZero', score: 61, view: 'system', vars: { checked, langs: Object.keys(RIGHT).length } }
    if (t.right < 5) return null
    const [m, n] = top(right)[0]
    return { score: 50 + Math.min(40, t.right / 5), view: 'system', vars: { n: t.right, model: pretty(m), top: n } }
  },
  travel: ({ zones }) => zones.length < 3 ? null : { score: 48 + zones.length * 5, view: 'far', vars: { n: zones.length, list: zones.map(z => 'UTC' + (z < 0 ? z : '+' + z)) } },
  weekday({ weekdays }) {
    const all = sum(weekdays), most = Math.max(...weekdays), weekend = (weekdays[0] + weekdays[6]) / all
    if (all < 200) return null
    return weekend > .3 ? { id: 'weekend', score: 30 + weekend * 60, view: 'ring', vars: { share: weekend } } : { score: 24, view: 'ring', vars: { wd: weekdays.indexOf(most), share: most / all } }
  },
  epic({ sessions }) {
    const s = [...sessions.values()].filter(s => !s.sub).sort((a, b) => b.tok - a.tok)[0]
    return !s || s.tok < 2e7 ? null : { score: 36 + Math.min(40, Math.log10(s.tok) * 4), view: s.agent, vars: { tok: s.tok, day: s.day, agent: nameOf(s.agent), calls: s.calls } }
  },
  monologue: ({ longest: l }) => l.out < 2e4 ? null : { score: 30 + Math.min(25, l.out / 8e3), view: 'star', vars: { out: l.out, model: pretty(l.model), day: l.day } },
  silence: ({ silence: s }) => s.n < 7 ? null : { score: 26 + Math.min(30, s.n / 2), view: 'ring', vars: s },
  growth({ months }) {
    const m = months.map((x, i) => ({ i, t: sum([...x.values()]) })).filter(x => x.t > 1e6), a = m[0], b = m.reduce((p, c) => c.t > (p?.t || 0) ? c : p, null)
    if (!a || !b || b.i <= a.i || b.t / a.t < 5) return null
    return { score: 34 + Math.min(40, Math.log10(b.t / a.t) * 14), view: 'ring', vars: { x: b.t / a.t, a: a.t, b: b.t, from: a.i, to: b.i }, series: months.map(x => sum([...x.values()])) }
  },
  priciest({ dayUsd }) {
    const [day, usd] = top(dayUsd)[0] || []
    return !day || usd < 50 ? null : { score: 40 + Math.min(40, Math.log10(usd) * 12), view: 'ring', vars: { day, usd } }
  },
  projects: ({ projects, t }) => projects.size < 8 ? null : { score: 28 + Math.min(20, projects.size / 10), view: 'system', vars: { n: projects.size, share: top(projects)[0][1] / t.tok } },
}

export function insights(raw, db, year) {
  const span = [Date.UTC(year, 0, 1) / 1000, Date.UTC(year + 1, 0, 1) / 1000]
  return Object.entries(detectors).flatMap(([id, find]) => {
    const r = find(raw, db, span)
    return r ? [{ id, ...r, score: Math.round(r.score) }] : []
  }).sort((a, b) => b.score - a.score)
}

// Findings written by a coding agent or by hand: every text is a string or an object with one string per language.
export const ownInsights = list => (list || []).map((x, i) => ({ id: x.id || 'own-' + i, score: 100, own: 1, view: x.view || 'system', big: x.big, title: x.title, text: x.text, series: x.series }))
