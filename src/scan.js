import { existsSync, statSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'
import { adapters } from './adapters/index.js'
import { makeCtx } from './ctx.js'
import { writer } from './store.js'

const mtime = p => { const s = statSync(p); return { size: s.size, at: s.mtimeMs } }

function stamp(path, v) {
  const m = mtime(path), w = existsSync(path + '-wal') ? mtime(path + '-wal') : { size: 0, at: 0 }
  return { size: m.size, text: [v, m.size, m.at, w.size, w.at].join(':') }
}

export async function scan(db, { roots, home, env, only, phrases, onProgress = () => {}, threads } = {}) {
  const ctx = makeCtx({ roots, home, env }), jobs = [], known = new Map(db.prepare('SELECT path,stamp FROM files').all().map(r => [r.path, r.stamp]))
  for (const a of adapters) {
    if (only && !only.includes(a.id)) continue
    let found = []
    try { found = a.find(ctx) } catch (e) { onProgress({ error: `${a.name}: ${e.message}` }) }
    for (const path of new Set(found)) {
      const s = stamp(path, a.v)
      if (known.get(`${a.id}|${path}`) !== s.text) jobs.push({ id: a.id, path, size: s.size, stamp: s.text })
    }
  }
  jobs.sort((a, b) => b.size - a.size)
  const total = jobs.reduce((s, j) => s + j.size, 0), write = writer(db), errors = []
  const done = db.prepare('INSERT OR REPLACE INTO files VALUES(?,?)')
  let bytes = 0, count = 0
  if (jobs.length) {
    const left = new Map(jobs.map(j => [`${j.id}|${j.path}`, j])), queue = [...jobs]
    const size = Math.max(1, Math.min(threads || Math.min(8, availableParallelism() - 1), jobs.length))
    await Promise.all(Array.from({ length: size }, () => new Promise((ok, fail) => {
      const w = new Worker(new URL('./worker.js', import.meta.url), { workerData: { roots, home, phrases, env: env && { ...env } } })
      const next = () => { const j = queue.shift(); j ? w.postMessage({ id: j.id, path: j.path }) : w.terminate().then(ok) }
      w.on('error', fail)
      w.on('message', m => {
        const job = left.get(`${m.id}|${m.path}`)
        let error = m.error
        try {
          write(m.id, m.events)
          if (!error) done.run(`${m.id}|${m.path}`, job.stamp)
        } catch (e) { error ||= e.message }
        if (error) errors.push(`${m.path}: ${error}`)
        bytes += job.size
        onProgress({ files: ++count, of: jobs.length, share: total ? bytes / total : 1 })
        next()
      })
      next()
    })))
  }
  try { claudeGaps(db, ctx) } catch (e) { errors.push(`stats-cache.json: ${e.message}`) }
  dropDoubles(db)
  return { files: jobs.length, errors }
}

// Claude Code deletes transcripts after 30 days but keeps daily token totals in stats-cache.json.
// Those totals add up every log line, and a response spans about two lines, so they are scaled by the days both sources cover.
const LINES_PER_RESPONSE = 2.1
function claudeGaps(db, ctx) {
  db.exec("DELETE FROM events WHERE key LIKE 'cs:%'")
  const real = new Map(db.prepare("SELECT date(ts,'unixepoch') d, sum(inp+cr+cw+\"out\") t FROM events WHERE agent='claude-code' GROUP BY 1").all().map(r => [r.d, r.t]))
  for (const dir of new Set([ctx.env.CLAUDE_CONFIG_DIR, ctx.home + '/.claude'].filter(Boolean))) {
    const d = ctx.json(dir + '/stats-cache.json')
    if (!d?.dailyModelTokens || !d.modelUsage) continue
    const sum = x => Object.values(x.tokensByModel).reduce((a, b) => a + b, 0)
    const both = d.dailyModelTokens.filter(x => real.has(x.date) && sum(x) > 0)
    const scale = both.length >= 3 ? Math.min(1, both.reduce((s, x) => s + real.get(x.date), 0) / both.reduce((s, x) => s + sum(x), 0)) : 1 / LINES_PER_RESPONSE
    const rows = []
    for (const x of d.dailyModelTokens) if (!real.has(x.date)) for (const [model, t] of Object.entries(x.tokensByModel)) {
      const u = d.modelUsage[model]
      if (!u) continue
      const all = u.inputTokens + u.outputTokens + u.cacheReadInputTokens + u.cacheCreationInputTokens, k = t * scale / all
      rows.push({ key: `cs:${x.date}:${model}`, provider: 'anthropic', model, ts: ctx.epoch(x.date + 'T12:00:00Z'), inp: u.inputTokens * k,
        cr: u.cacheReadInputTokens * k, cw: u.cacheCreationInputTokens * k, out: u.outputTokens * k, session: 'stats-cache', est: 1 })
    }
    writer(db)('claude-code', rows)
  }
}

// Day totals imported from tokscale are only for agents that no adapter here covered.
const SAME = { claude: 'claude-code', antigravity: 'antigravity-ide', 'antigravity-cli': 'antigravity', kilocode: 'kilo-vscode', roocode: 'roo' }
function dropDoubles(db) {
  const mine = new Set(db.prepare("SELECT DISTINCT agent a FROM events WHERE key NOT LIKE 'ts:%'").all().map(r => r.a))
  for (const { a } of db.prepare("SELECT DISTINCT agent a FROM events WHERE key LIKE 'ts:%'").all()) {
    if (mine.has(SAME[a] || a)) db.prepare("DELETE FROM events WHERE agent=? AND key LIKE 'ts:%'").run(a)
  }
}
