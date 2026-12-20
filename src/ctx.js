import { closeSync, copyFileSync, existsSync, constants, mkdtempSync, openSync, readFileSync, readdirSync, readSync, rmSync, statSync } from 'node:fs'
import { homedir, platform, tmpdir } from 'node:os'
import { join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { constants as zc, zstdDecompressSync } from 'node:zlib'
import { listen } from './phrase.js'

process.removeAllListeners('warning')
const { DatabaseSync } = await import('node:sqlite')

export function makeCtx({ home = homedir(), env = process.env, os = platform(), roots = {}, phrases } = {}) {
  const expand = p => p.replace(/^~(?=$|[\\/])/, home)
  const ctx = {
    home, env, os, expand,
    exists: existsSync,
    says: listen(phrases),

    roots(id, ...defaults) {
      const all = [...defaults, ...(roots[id] || [])].filter(Boolean).map(expand)
      return [...new Set(all)].filter(existsSync)
    },

    walk(dir, re) {
      const out = []
      const go = d => {
        let list
        try { list = readdirSync(d, { withFileTypes: true }) } catch { return }
        for (const e of list) {
          const p = join(d, e.name)
          if (e.isDirectory()) { if (e.name !== 'node_modules') go(p) } else if (re.test(p)) out.push(p)
        }
      }
      if (existsSync(dir)) statSync(dir).isFile() ? re.test(dir) && out.push(dir) : go(dir)
      return out.sort()
    },

    *lines(path) {
      if (path.endsWith('.zst') || path.endsWith('.zstd')) {
        let text
        try { text = zstdDecompressSync(readFileSync(path), { finishFlush: zc.ZSTD_e_flush }).toString('utf8') } catch { return }
        yield* text.split('\n')
        return
      }
      const fd = openSync(path, 'r'), buf = Buffer.allocUnsafe(1 << 20), dec = new StringDecoder('utf8')
      let rest = ''
      try {
        for (let n; (n = readSync(fd, buf, 0, buf.length, null)) > 0;) {
          const parts = dec.write(buf.subarray(0, n)).split('\n')
          if (parts.length === 1) { rest += parts[0]; continue }
          parts[0] = rest + parts[0]
          rest = parts.pop()
          yield* parts
        }
      } finally { closeSync(fd) }
      if (rest) yield rest
    },

    *jsonl(path, ...needles) {
      for (const l of ctx.lines(path)) {
        if (!l || (needles.length && !needles.some(n => l.includes(n)))) continue
        try { yield JSON.parse(l) } catch {}
      }
    },

    json(path) { try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return null } },

    // Read-only open. A WAL database whose owner is not running refuses that, so fall back to a private copy.
    db(path, fn) {
      const use = file => {
        const d = new DatabaseSync(file, { readOnly: file === path })
        try {
          d.prepare('SELECT count(*) FROM sqlite_master').get()
          return { value: fn({
            all: (sql, ...a) => d.prepare(sql).all(...a),
            each: (sql, ...a) => d.prepare(sql).iterate(...a),
            has: (table, column) => d.prepare(`SELECT count(*) n FROM pragma_table_info(?) ${column ? 'WHERE name=?' : ''}`).get(...[table, column].filter(Boolean)).n > 0,
          }) }
        } finally { d.close() }
      }
      try { return use(path).value } catch (e) { if (!/unable to open|readonly|locked/i.test(e.message)) throw e }
      const dir = mkdtempSync(join(tmpdir(), 'agent-universe-')), copy = join(dir, 'x.db')
      try {
        for (const s of ['', '-wal']) if (existsSync(path + s)) copyFileSync(path + s, copy + s, constants.COPYFILE_FICLONE)
        return use(copy).value
      } finally { rmSync(dir, { recursive: true, force: true }) }
    },

    epoch(x) {
      if (x == null || x === '') return null
      if (typeof x === 'bigint') x = Number(x)
      if (typeof x === 'string' && /^\d+(\.\d+)?$/.test(x)) x = +x
      if (typeof x === 'number') return x > 1e17 ? x / 1e9 : x > 1e14 ? x / 1e6 : x > 1e11 ? x / 1e3 : x > 0 ? x : null
      if (typeof x !== 'string') return null
      const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(x) ? x : x.replace(' ', 'T') + 'Z')
      return Number.isNaN(t) ? null : t / 1000
    },

    // Where desktop apps keep their data: Application Support, %APPDATA%, ~/.config.
    appData(...parts) {
      const bases = os === 'darwin' ? [join(home, 'Library/Application Support')]
        : os === 'win32' ? [env.APPDATA, env.LOCALAPPDATA].filter(Boolean)
          : [env.XDG_CONFIG_HOME || join(home, '.config')]
      return bases.map(b => join(b, ...parts))
    },
    dataHome: (...parts) => join(env.XDG_DATA_HOME || join(home, '.local/share'), ...parts),
    vscode(ext) {
      const apps = ['Code', 'Code - Insiders', 'VSCodium', 'Cursor', 'Windsurf', 'Antigravity', 'Trae', 'Kiro']
      return [...apps.flatMap(a => ctx.appData(a, 'User/globalStorage', ext)),
        ...['.vscode-server', '.cursor-server', '.windsurf-server'].map(s => join(home, s, 'data/User/globalStorage', ext))].filter(existsSync)
    },
  }
  return ctx
}
