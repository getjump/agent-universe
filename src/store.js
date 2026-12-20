import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

process.removeAllListeners('warning')
const { DatabaseSync } = await import('node:sqlite')

export const HOME = process.env.AGENT_UNIVERSE_HOME || join(homedir(), '.agent-universe')
const at = (...p) => join(HOME, ...p)
export const paths = { db: at('events.db'), config: at('config.json'), insights: at('insights.json'), pages: at('pages'), lang: at('lang'), site: at('site'), imports: at('import') }

const COLS = ['key', 'agent', 'provider', 'model', 'ts', 'inp', 'cr', 'cw', 'out', 'session', 'sub', 'cost', 'project', 'est', 'whole', 'aux', 'right', 'via']
const q = c => `"${c}"`

export function readJson(file, fallback) {
  if (!existsSync(file)) return fallback
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch (e) { throw new Error(`${file}: ${e.message}`) }
}
export const writeJson = (file, v) => { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, JSON.stringify(v, null, 2) + '\n') }

export function openStore(file = paths.db, { readOnly = false } = {}) {
  if (file !== ':memory:') mkdirSync(join(file, '..'), { recursive: true })
  const db = new DatabaseSync(file, { readOnly })
  db.exec('PRAGMA busy_timeout=20000')
  if (!readOnly) db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=OFF;
    CREATE TABLE IF NOT EXISTS events(key TEXT PRIMARY KEY, agent TEXT, provider TEXT, model TEXT, ts REAL, inp INT, cr INT, cw INT, "out" INT,
      session TEXT, sub INT, cost REAL, project TEXT, est INT, whole INT, aux INT, "right" INT, via TEXT) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS tools(id TEXT PRIMARY KEY, agent TEXT, model TEXT, ts REAL, session TEXT, name TEXT) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY, stamp TEXT) WITHOUT ROWID;`)
  if (!readOnly && !db.prepare('PRAGMA table_info(events)').all().some(c => c.name === 'via')) db.exec('ALTER TABLE events ADD COLUMN via TEXT')
  // Before version 1 a 0 meant "not in English" and was also given to answers without text. The logs that still exist are read again.
  if (!readOnly && !db.prepare('PRAGMA user_version').get().user_version) db.exec('UPDATE events SET "right"=NULL WHERE "right"=0; PRAGMA user_version=1')
  return db
}

const n = v => Number.isFinite(+v) && +v > 0 ? Math.round(+v) : 0

export function writer(db) {
  const ev = db.prepare(`INSERT INTO events(${COLS.map(q)}) VALUES(${COLS.map(() => '?')}) ON CONFLICT(key) DO UPDATE SET
    inp=iif(excluded."out">"out",excluded.inp,inp), cr=iif(excluded."out">"out",excluded.cr,cr), cw=iif(excluded."out">"out",excluded.cw,cw),
    "out"=max("out",excluded."out"), ts=min(ts,excluded.ts), sub=max(sub,excluded.sub), cost=coalesce(cost,excluded.cost), project=coalesce(project,excluded.project), via=coalesce(via,excluded.via),
    "right"=iif("right" IS NULL,excluded."right","right"|coalesce(excluded."right",0))`)
  const tool = db.prepare('INSERT OR IGNORE INTO tools VALUES(?,?,?,?,?,?)')
  return (agentId, events) => {
    db.exec('BEGIN')
    for (const e of events) {
      const agent = e.agent || agentId
      ev.run(String(e.key), agent, e.provider ?? null, e.model ?? null, e.ts, n(e.inp), n(e.cr), n(e.cw), n(e.out), e.session ?? null,
        e.sub ? 1 : 0, e.cost ?? null, e.project ?? null, e.est ? 1 : 0, e.whole ? 1 : 0, e.aux ? 1 : 0, e.right == null ? null : e.right | 0, e.via ?? null)
      for (const [id, name] of e.tools || []) if (id && name) tool.run(`${agent}:${id}`, agent, e.model ?? null, e.ts, e.session ?? null, String(name).slice(0, 80))
    }
    db.exec('COMMIT')
  }
}
