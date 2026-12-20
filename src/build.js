import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { adapters } from './adapters/index.js'
import { aggregate, years } from './aggregate.js'
import { makeClock } from './clock.js'
import { insights, ownInsights } from './insights.js'
import { packs } from './lang.js'
import { finding, fmt } from '../web/i18n.js'
import { apiCost, norm, pretty } from './models.js'
import { paths, readJson } from './store.js'

const web = name => readFileSync(new URL('../web/' + name, import.meta.url), 'utf8')
const fill = (html, langs) => html.replace('/*@include lang*/', () => `const LANGS = ${safe(langs)}`).replace(/\/\*@include ([\w.]+)\*\//g, (_, name) => web(name).replace(/^export .*$/gm, '').trim())
const safe = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '')
// The pages hold personal totals, so they can load three.js and the fonts and nothing else, and have nowhere to send a request.
// three.js must match its npm package. jsDelivr makes the .min.js files itself and they can change, so the originals are used.
const THREE = 'https://cdn.jsdelivr.net/npm/three@0.186.0/build/'
const HASHES = { 'three.module.js': 'sha384-m8JoFX52V6NGv2usipnlLJKnJfL7IE8dbniPDDCSGSQv3Hm4n6PjfV6syVwfuoRc', 'three.core.js': 'sha384-mdKeCwPEcbDvzaxwhm+MVuLoMou+E7jQqrs4tmu/n8HBYPGI1kZt0MkJxlMR4zFM' }
const CSP = `default-src 'none'; script-src 'unsafe-inline' ${THREE}; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data: blob:; base-uri 'none'; form-action 'none'`
const MAP = JSON.stringify({ imports: { three: THREE + 'three.module.js' }, integrity: Object.fromEntries(Object.entries(HASHES).map(([f, h]) => [THREE + f, h])) })
function guard(html) {
  const tags = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">${html.includes("import('three')") ? `<script type="importmap">${MAP}</script>` : ''}`
  const at = /<head\b[^>]*>/i.exec(html) || /<!doctype[^>]*>/i.exec(html), i = at ? at.index + at[0].length : 0
  return html.slice(0, i) + '\n' + tags + html.slice(i)
}
const CHANNELS = {
  openrouter: 'OpenRouter', 'opencode-go': 'OpenCode Go', 'command-code': 'Command Code', commandcode: 'Command Code', zai: 'Z.ai', google: 'Google', 'github-copilot': 'GitHub Copilot', moonshot: 'Moonshot',
  deepseek: 'DeepSeek', mistralai: 'Mistral', xai: 'xAI', alibaba: 'Alibaba', venice: 'Venice', typesafe: 'Typesafe', groq: 'Groq', bedrock: 'Amazon Bedrock',
}

export function clockOf(db) {
  return makeClock(db.prepare("SELECT path FROM files WHERE path LIKE 'codex|%'").all().map(r => r.path))
}

// Functions for the read-only SQL that agents and pages use.
export function teach(db, clock = clockOf(db)) {
  db.function('local', { deterministic: true }, ts => { if (ts == null) return null; const l = clock.local(ts); return `${l.day} ${String(Math.floor(l.hour)).padStart(2, '0')}:${String(Math.round(l.hour % 1 * 60)).padStart(2, '0')}` })
  db.function('model', { deterministic: true }, m => pretty(norm(m)))
  db.function('price', { deterministic: true, varargs: true }, (m, inp, cr, cw, out, cost) => cost || apiCost(norm(m), { inp, cr, cw, out }))
  db.exec('PRAGMA query_only=1')
  return db
}

export function query(db, sql) {
  if (!/^\s*(select|with)\b/i.test(sql)) throw new Error('only SELECT queries are allowed')
  return db.prepare(sql).all()
}

// The store of a count keeps one bit per phrase in "right".
export function counted(db, phrases, year) {
  const last = years(db, clockOf(db)).at(-1), y = year || last || new Date().getFullYear()
  teach(db)
  const from = `FROM events WHERE "right" IS NOT NULL AND NOT est AND NOT whole AND NOT aux AND local(ts) LIKE '${+y}-%'`
  const by = (column, where) => Object.fromEntries(db.prepare(`SELECT ${column} k, count(*) n ${from} ${where} GROUP BY 1 ORDER BY 2 DESC`).all().map(r => [r.k, r.n]))
  const total = where => db.prepare(`SELECT count(*) n ${from} ${where}`).get().n
  return {
    year: y, answers: total(''), answersByAgent: by('agent', ''), any: total('AND "right">0'),
    phrases: phrases.map((phrase, i) => {
      const where = `AND "right">>${i}&1`
      return { phrase, answers: total(where), agents: by('agent', where), models: by('model(model)', where), months: by('substr(local(ts),1,7)', where) }
    }),
  }
}

export function collect(db, { year, lang, config = {}, own: mine = paths.insights } = {}) {
  const clock = clockOf(db), all = years(db, clock)
  const pick = year ? [year] : all.toReversed()
  for (const y of pick) {
    const got = aggregate(db, { year: y, clock, plans: config.plans || [] })
    if (!got) continue
    const own = ownInsights((mine ? readJson(mine, []) : []).filter(x => !x.year || x.year === y))
    got.data.insights = [...own, ...insights(got.raw, db, y).filter(i => !own.some(o => o.id === i.id))]
    got.data.channels.forEach(c => { c.name = CHANNELS[c.id] })
    if (config.tips === false) got.data.savings = {}
    got.data.notes = config.notes || []
    got.data.lang = lang || config.lang
    return { data: got.data, years: all }
  }
  return { data: null, years: all }
}

export function build(db, { out = paths.site, pages = paths.pages, ...options } = {}) {
  const { data, years: all } = collect(db, options)
  if (!data) return { data, years: all }
  mkdirSync(out, { recursive: true })
  const langs = packs(), errors = [], found = existsSync(pages) ? readdirSync(pages).filter(f => f.endsWith('.html')).sort() : []
  data.pages = found.map(file => {
    const html = readFileSync(join(pages, file), 'utf8')
    return { href: 'pages/' + file, title: /<title>([^<]*)<\/title>/.exec(html)?.[1].trim() || basename(file, '.html') }
  })
  if (found.length) { mkdirSync(join(out, 'pages'), { recursive: true }); teach(db) }
  for (const file of found) {
    const html = fill(readFileSync(join(pages, file), 'utf8'), langs).replace(/(<script\b[^>]*\bdata-sql="([^"]+)"[^>]*>)[^<]*(<\/script>)/g, (all, open, sql, close) => {
      try { return open + safe(query(db, sql.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'))) + close } catch (e) { errors.push(`${file}: ${e.message}\n  ${sql}`); return open + '[]' + close }
    })
    writeFileSync(join(out, 'pages', file), guard(html))
  }
  const title = fmt(langs[data.lang] || langs.en).fill((langs[data.lang] || langs.en).ui.title, data)
  const page = name => guard(fill(web(name), langs)).replace('<title>Agent Universe</title>', () => `<title>${title.replace(/</g, '')}</title>`)
    .replace('<script type="application/json" id="data">null</script>', () => `<script type="application/json" id="data">${safe(data)}</script>`)
  writeFileSync(join(out, 'index.html'), page('universe.html'))
  writeFileSync(join(out, 'video.html'), page('video.html'))
  return { data, years: all, errors, file: join(out, 'index.html') }
}

export function newPage(slug, title, year, lang = 'en') {
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(slug)) throw new Error('page name: use lowercase letters, digits and dashes')
  const file = join(paths.pages, slug + '.html')
  if (existsSync(file)) throw new Error(`${file} already exists`)
  mkdirSync(paths.pages, { recursive: true })
  const text = (title || slug.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase())).replace(/[<>&{}]/g, '')
  writeFileSync(file, web('page.html').replaceAll('{{title}}', text).replaceAll('{{year}}', year).replaceAll('{{lang}}', lang))
  return file
}

// Findings with their words filled in, for the terminal and for agents.
export const worded = (list, pack) => list.map(({ vars, more, own, ...x }) => ({ ...x, ...finding({ vars, more, own, ...x }, pack) }))

export const supported = () => adapters.filter(a => a.id !== 'import')
