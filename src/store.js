import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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

// The store names folders and tools, so other accounts on this computer are kept out. A folder chosen with AGENT_UNIVERSE_HOME keeps its own mode.
const restrict = (path, mode) => { try { chmodSync(path, mode) } catch {} }
export function makeHome() {
  mkdirSync(HOME, { recursive: true, mode: 0o700 })
  if (!process.env.AGENT_UNIVERSE_HOME) restrict(HOME, 0o700)
}

export function openStore(file = paths.db, { readOnly = false } = {}) {
  if (file !== ':memory:') mkdirSync(join(file, '..'), { recursive: true })
  const db = new DatabaseSync(file, { readOnly })
  db.exec('PRAGMA busy_timeout=20000')
  if (file !== ':memory:' && !readOnly) restrict(file, 0o600)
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

// Logs are written by other programs, so a field can hold anything. A value of the wrong kind is left out, the rest of the line stays.
const n = v => Number.isFinite(+v) && +v > 0 ? Math.round(+v) : 0
const s = v => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null
const usd = v => /^(number|string)$/.test(typeof v) && v !== '' && Number.isFinite(+v) ? +v : null

// One answer can be in several files: forks copy their history, and some agents also keep a database. Files are read in any order,
// so the rules must give the same row for each order. The session comes from a subagent's copy if there is one, then the first by name.
const WINS = `("session" IS NULL OR excluded.sub>sub OR (excluded.sub=sub AND excluded."session"<"session"))`
const pick = (which, c) => `${c}=coalesce(${which}(${c},excluded.${c}),${c},excluded.${c})`

export function writer(db) {
  const ev = db.prepare(`INSERT INTO events(${COLS.map(q)}) VALUES(${COLS.map(() => '?')}) ON CONFLICT(key) DO UPDATE SET
    inp=iif(excluded."out">"out",excluded.inp,inp), cr=iif(excluded."out">"out",excluded.cr,cr), cw=iif(excluded."out">"out",excluded.cw,cw),
    "out"=max("out",excluded."out"), ts=min(ts,excluded.ts), sub=max(sub,excluded.sub), aux=max(aux,excluded.aux), ${pick('max', 'cost')}, ${pick('min', 'project')}, ${pick('min', 'via')},
    "session"=iif(${WINS},coalesce(excluded."session","session"),"session"),
    "right"=iif("right" IS NULL,excluded."right","right"|coalesce(excluded."right",0))`)
  const tool = db.prepare(`INSERT INTO tools VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET ts=min(ts,excluded.ts), "session"=min("session",excluded."session")
    WHERE excluded.ts<ts OR excluded."session"<"session"`)
  return (agentId, events) => {
    db.exec('BEGIN')
    try {
      for (const e of events) {
        const agent = s(e.agent) || agentId, model = s(e.model), session = s(e.session), ts = +e.ts
        if (!(ts > 0 && ts < 4.1e9)) continue
        ev.run(String(e.key), agent, s(e.provider), model, ts, n(e.inp), n(e.cr), n(e.cw), n(e.out), session,
          e.sub ? 1 : 0, usd(e.cost), s(e.project), e.est ? 1 : 0, e.whole ? 1 : 0, e.aux ? 1 : 0, e.right == null ? null : e.right | 0, s(e.via))
        for (const [id, name] of e.tools || []) if (id && typeof name === 'string' && name) tool.run(`${agent}:${id}`, agent, model, ts, session, name.slice(0, 80))
      }
      db.exec('COMMIT')
    } catch (x) {
      try { db.exec('ROLLBACK') } catch {}
      throw x
    }
  }
}
