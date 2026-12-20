import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { zstdCompressSync } from 'node:zlib'
import { finding, fmt } from '../web/i18n.js'
import { checkPack, newPack, packs } from '../src/lang.js'
import { aggregate } from '../src/aggregate.js'
import { listen, RIGHT } from '../src/phrase.js'
import { installed } from '../src/ask.js'
import { build, collect, query, teach, worded } from '../src/build.js'
import { makeClock } from '../src/clock.js'
import { fillDemo } from '../src/demo.js'
import { apiCost, norm, pretty, priced, released } from '../src/models.js'
import { scan } from '../src/scan.js'
import { serve } from '../src/show.js'
import { collect as group, otherModels, otherProviders, samePrice } from '../src/savings.js'
import { adapters } from '../src/adapters/index.js'
import { makeCtx } from '../src/ctx.js'
import { openStore, writer } from '../src/store.js'

const dirs = []
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'au-test-')); dirs.push(d); return d }
after(() => dirs.forEach(d => rmSync(d, { recursive: true, force: true })))
const put = (home, path, data) => { const f = join(home, path); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, data); return f }
const lines = (...x) => x.map(v => JSON.stringify(v)).join('\n') + '\n'
const CLI = fileURLToPath(new URL('../bin/agent-universe.js', import.meta.url))
const env = home => ({ PATH: process.env.PATH, HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot, APPDATA: join(home, 'AppData'), AGENT_UNIVERSE_HOME: join(home, 'data'), CI: '1' })
async function read(home, only) {
  const db = openStore(':memory:'), r = await scan(db, { home, env: {}, threads: 1, only: [].concat(only) })
  assert.deepEqual(r.errors, [])
  return { db, rows: db.prepare('SELECT * FROM events ORDER BY ts, key').all(), tools: db.prepare('SELECT * FROM tools ORDER BY id').all() }
}

const claude = (id, block, usage, more = {}) => ({ type: 'assistant', timestamp: '2026-05-01T10:00:00Z', sessionId: 's1', cwd: '/w', ...more,
  message: { id, model: 'claude-opus-4-8', content: [block], usage: { input_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20, output_tokens: usage } } })

test('claude code: repeated lines of one response count once, subagents get their own session', async () => {
  const home = tmp(), body = lines(claude('m1', { type: 'text', text: "You're absolutely right" }, 1), claude('m1', { type: 'tool_use', id: 't1', name: 'Bash' }, 40), claude('m2', { type: 'text', text: 'ok' }, 7, { isSidechain: true, agentId: 'a9' }))
  put(home, '.claude/projects/p/s1.jsonl', body)
  put(home, '.claude/projects/p/copy.jsonl.zst', zstdCompressSync(Buffer.from(body)))
  const { rows, tools } = await read(home, 'claude-code')
  assert.equal(rows.length, 2)
  const [a, b] = rows
  assert.deepEqual([a.inp, a.cr, a.cw, a.out, a.right, a.session], [5, 100, 20, 40, 1, 's1'])
  assert.deepEqual([b.sub, b.session], [1, 's1/a9'])
  assert.deepEqual(tools.map(t => t.name), ['Bash'])
})

test('claude code: days without transcripts come from the scaled daily counter', async () => {
  const home = tmp()
  put(home, '.claude/projects/p/s1.jsonl', lines(claude('m1', { type: 'text', text: 'ok' }, 40)))
  put(home, '.claude/stats-cache.json', JSON.stringify({ dailyModelTokens: [{ date: '2026-04-01', tokensByModel: { 'claude-opus-4-8': 2100 } }, { date: '2026-05-01', tokensByModel: { 'claude-opus-4-8': 999 } }],
    modelUsage: { 'claude-opus-4-8': { inputTokens: 10, outputTokens: 10, cacheReadInputTokens: 70, cacheCreationInputTokens: 10 } } }))
  const { rows } = await read(home, 'claude-code'), est = rows.filter(r => r.est)
  assert.equal(est.length, 1)
  assert.equal(est[0].inp + est[0].cr + est[0].cw + est[0].out, 1000)
})

test('codex: response records win over running totals, forked history is not counted twice', async () => {
  const home = tmp(), usage = { input_tokens: 100, cached_input_tokens: 60, output_tokens: 9 }
  const total = (ts, t, u) => ({ timestamp: ts, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: t, last_token_usage: u } } })
  const history = [{ timestamp: '2026-03-01T10:00:00Z', type: 'session_meta', payload: { id: 'one', cwd: '/w' } }, { timestamp: '2026-03-01T10:00:00Z', type: 'turn_context', payload: { model: 'gpt-5.3-codex' } },
    total('2026-03-01T10:00:01Z', usage, usage), total('2026-03-01T10:00:02Z', usage, usage)]
  put(home, '.codex/sessions/2026/03/01/rollout-a.jsonl', lines(...history))
  put(home, '.codex/sessions/2026/03/02/rollout-b.jsonl', lines(...history, { timestamp: '2026-03-02T10:00:00Z', type: 'token_usage_record', payload: { response_id: 'r1', model: 'gpt-6-sol', usage } }))
  const { rows } = await read(home, 'codex')
  assert.deepEqual(rows.map(r => [r.model, r.inp, r.cr, r.out]), [['gpt-5.3-codex', 40, 60, 9], ['gpt-6-sol', 40, 60, 9]])
})

test('pi and omp: nested files are subagents, cost comes from the log', async () => {
  const home = tmp(), m = (ts, out) => ({ type: 'message', timestamp: ts, message: { role: 'assistant', provider: 'openrouter', model: 'z-ai/glm-5.2', usage: { input: 10, cacheRead: 5, cacheWrite: 1, output: out, cost: { total: .25 } }, content: [{ type: 'toolCall', id: 'c' + out, name: 'bash' }] } })
  put(home, '.omp/agent/sessions/p/2026-11-01T10.jsonl', lines({ type: 'session', cwd: '/w' }, m('2026-11-01T10:00:00Z', 3)))
  put(home, '.omp/agent/sessions/p/2026-11-01T10/Scout.jsonl', lines(m('2026-11-01T10:01:00Z', 4)))
  const { rows, tools } = await read(home, 'omp')
  assert.deepEqual(rows.map(r => [r.sub, r.inp, r.cr, r.cw, r.out, r.cost, r.project]), [[0, 10, 5, 1, 3, .25, '/w'], [1, 10, 5, 1, 4, .25, null]])
  assert.equal(tools.length, 2)
})

test('opencode: reads the database and older message files', async () => {
  const home = tmp(), msg = (out, id) => ({ id, sessionID: 's', role: 'assistant', providerID: 'openai', modelID: 'gpt-5.3-codex', time: { created: 1772000000000 }, tokens: { input: 1, output: out, reasoning: 2, cache: { read: 3, write: 4 } }, cost: 0 })
  const file = put(home, '.local/share/opencode/opencode.db', ''), d = new DatabaseSync(file)
  d.exec('CREATE TABLE session(id,parent_id,directory);CREATE TABLE message(id,session_id,time_created,data);CREATE TABLE part(message_id,data)')
  d.prepare('INSERT INTO session VALUES(?,?,?)').run('s', 'parent', '/w')
  d.prepare('INSERT INTO message VALUES(?,?,?,?)').run('m1', 's', 1772000000000, JSON.stringify(msg(10)))
  d.prepare('INSERT INTO part VALUES(?,?)').run('m1', JSON.stringify({ type: 'tool', callID: 'c1', tool: 'read' }))
  d.close()
  put(home, '.local/share/opencode/storage/message/s/m1.json', JSON.stringify(msg(10, 'm1')))
  put(home, '.local/share/opencode/storage/message/s/m0.json', JSON.stringify(msg(20, 'm0')))
  const { rows, tools } = await read(home, 'opencode')
  assert.deepEqual(rows.map(r => [r.key, r.inp, r.cr, r.cw, r.out]), [['oc:m0', 1, 3, 4, 22], ['oc:m1', 1, 3, 4, 12]])
  assert.equal(tools[0].name, 'read')
})

test('antigravity: reads the protobuf rows', async () => {
  const varint = n => { const b = []; do { b.push(n % 128 + (n > 127 ? 128 : 0)); n = Math.floor(n / 128) } while (n); return Buffer.from(b) }
  const pb = o => Buffer.concat(Object.entries(o).map(([k, v]) => typeof v === 'number' ? Buffer.concat([varint(k * 8), varint(v)]) : (b => Buffer.concat([varint(k * 8 + 2), varint(b.length), b]))(Buffer.isBuffer(v) ? v : Buffer.from(v))))
  const home = tmp(), file = put(home, '.gemini/antigravity-cli/conversations/c1.db', ''), d = new DatabaseSync(file)
  d.exec('CREATE TABLE gen_metadata(idx,data);CREATE TABLE steps(step_type,metadata);CREATE TABLE trajectory_metadata_blob(data)')
  const at = pb({ 4: pb({ 1: 1781000000 }) })
  d.prepare('INSERT INTO gen_metadata VALUES(0,?)').run(pb({ 1: pb({ 4: pb({ 2: 300, 3: 20, 5: 4000, 11: 'resp' }), 9: at, 19: 'gemini-4-neon' }) }))
  d.prepare('INSERT INTO trajectory_metadata_blob VALUES(?)').run(pb({ 1: pb({ 1: 'file:///w%20x' }) }))
  d.close()
  const { rows } = await read(home, 'antigravity')
  assert.deepEqual(rows.map(r => [r.key, r.model, r.ts, r.inp, r.cr, r.out, r.project]), [['ag:resp', 'gemini-4-neon', 1781000000, 300, 4000, 20, '/w x']])
})

test('import: tokscale days are dropped for agents that were read directly', async () => {
  const home = tmp(), day = client => ({ client, modelId: 'm', providerId: 'p', tokens: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, reasoning: 5 }, cost: 1, messages: 1 })
  put(home, '.claude/projects/p/s1.jsonl', lines(claude('m1', { type: 'text', text: 'ok' }, 40)))
  put(home, '.agent-universe/import/t.json', JSON.stringify({ contributions: [{ date: '2026-05-01', clients: [day('claude'), day('trae')] }] }))
  const { rows } = await read(home, ['claude-code', 'import'])
  assert.deepEqual(rows.map(r => [r.agent, r.inp + r.cr + r.cw + r.out]).sort(), [['claude-code', 165], ['trae', 15]])
})

test('scan: unchanged files are skipped and deleted logs stay in the store', async () => {
  const home = tmp(), db = openStore(':memory:'), o = { home, env: {}, threads: 1, only: ['claude-code'] }, f = put(home, '.claude/projects/p/s1.jsonl', lines(claude('m1', { type: 'text', text: 'ok' }, 40)))
  assert.equal((await scan(db, o)).files, 1)
  assert.equal((await scan(db, o)).files, 0)
  rmSync(f)
  await scan(db, o)
  assert.equal(db.prepare('SELECT count(*) n FROM events').get().n, 1)
})

test('model names from different agents meet in one row', () => {
  for (const x of ['claude-opus-4-5-20251101', 'anthropic/claude-opus-4.5', 'claude-opus-4-5', 'claude-opus-4.5:free']) assert.equal(norm(x), 'claude-opus-4.5')
  assert.equal(pretty(norm('openai/gpt-6.1-sol')), 'GPT-6.1 Sol')
})

test('clock: codex file names give the real time zone of each day', () => {
  const id = ms => { const h = ms.toString(16).padStart(12, '0'); return `${h.slice(0, 8)}-${h.slice(8)}-7000-8000-000000000000` }
  const utc = Date.parse('2026-06-01T20:00:00Z'), c = makeClock([`/x/rollout-2026-06-02T03-00-00-${id(utc)}.jsonl`])
  assert.deepEqual(c.offsets, [7])
  assert.equal(c.local(utc / 1000).day, '2026-06-02')
})

test('demo: totals, findings and subscriptions', () => {
  const db = openStore(':memory:'), config = fillDemo(db, 2026), { data } = collect(db, { year: 2026, config })
  const all = db.prepare('SELECT sum(inp+cr+cw+"out") t, count(*) n FROM events').get()
  assert.equal(data.total, all.t)
  assert.equal(data.calls, all.n)
  assert.equal(data.agents.reduce((a, x) => a + x.tok, 0), data.total)
  assert.equal(Object.values(data.days).flatMap(d => Object.values(d)).reduce((a, b) => a + b, 0), data.total)
  assert.ok(data.insights.length >= 10)
  for (const pack of Object.values(packs(''))) for (const i of worded(data.insights, pack)) for (const k of ['big', 'title', 'text']) assert.ok(i[k] && !/undefined|NaN|null|[{}]/.test(i[k]), `${pack.code} ${i.id}.${k}: ${i[k]}`)
  assert.equal(data.plans.length, 2)
  for (const s of [data.savings.models, data.savings.providers]) assert.ok(s.rows.length && s.now < s.then + .01 && s.then <= s.usd, JSON.stringify(s))
  assert.ok(data.plans.every(p => p.value > 0 && p.paid > 0))
  assert.ok(!JSON.stringify(data).includes('demo-3'), 'folder names stay out of the page')
})

test('aggregate: one response is enough, no logs give null', () => {
  const db = openStore(':memory:'), clock = makeClock()
  assert.equal(aggregate(db, { year: 2026, clock }), null)
  writer(db)('pi', [{ key: 'a', ts: Date.UTC(2026, 5, 5, 12) / 1000, model: 'kimi-k3', inp: 10, out: 5, session: 's' }])
  const { data } = collect(db, {})
  assert.deepEqual([data.year, data.total, data.activeDays, data.agents[0].name], [2026, 15, 1, 'Pi'])
})

test('savings: cheaper models by day, cheaper providers, nothing invented for unknown models', () => {
  const table = JSON.parse(readFileSync(new URL('../src/savings.json', import.meta.url)))
  for (const [m, list] of Object.entries(table.instead)) assert.ok(priced(m) && list.every(x => priced(x) && released(x) && x !== m), m)
  for (const [m, list] of Object.entries(table.endpoints)) assert.ok(list.length && list.every(([name, ...p]) => name && p.every(x => x >= 0)), m)

  const use = { inp: 1e6, cr: 5e7, cw: 0, out: 2e5, provider: 'openrouter' }, [m, list] = Object.entries(table.instead).find(([m, l]) => l.every(x => apiCost(x, use) < apiCost(m, use)))
  const usd = apiCost(m, use), low = Math.min(...list.map(x => apiCost(x, use))), run = (day, model = m, e = use) => { const g = new Map(); group(g, model, day, e, usd); return g }
  assert.deepEqual([otherModels(run('2020-01-01')).then, otherModels(run('2020-01-01')).now], [usd, low])
  assert.equal(otherModels(run('2099-01-01')).then, low)
  assert.deepEqual([otherModels(run('2099-01-01')).money, otherModels(run('2099-01-01', m, { ...use, provider: 'anthropic' })).money], [usd - low, 0])
  assert.deepEqual([otherModels(run('2099-01-01', 'no-such-model')).now, otherProviders(run('', 'no-such-model')).now], [usd, usd])

  const [k, offers] = Object.entries(table.endpoints)[0], best = Math.min(...offers.map(([, a, b, c]) => (use.inp * a + use.cr * b + use.out * c) / 1e6)), paid = new Map()
  group(paid, k, '', use, best + 10)
  const got = otherProviders(paid)
  assert.ok(Math.abs(got.usd - got.now - 10) < 1e-6 && got.rows.length === 1)

  const [name, a, b, c] = table.charged[k].find(x => x[1] > 0), cost = (use.inp * a + use.cr * b + use.out * c) / 1e6
  assert.deepEqual([{ cost }, { cost, via: name }, { cost, via: 'Somebody else' }, { cost: cost * 1e3 }, { cost: 0 }, {}].map(e => samePrice(k, { ...use, ...e })), [true, true, false, false, false, false])
  const dearer = new Map()
  group(dearer, m, '2099-01-01', use, usd * 3)
  assert.ok(Math.abs(otherModels(dearer).usd - otherModels(dearer).now - (usd - low)) < 1e-9, 'a price cut is not a saving')
})

test('store: an older database gets the new column', () => {
  const file = join(tmp(), 'old.db'), old = openStore(file)
  old.exec('ALTER TABLE events DROP COLUMN via'); old.close()
  const db = openStore(file)
  writer(db)('omp', [{ key: 'a', ts: 1, out: 1 }])
  writer(db)('omp', [{ key: 'a', ts: 1, out: 1, via: 'Cloudflare' }])
  const { via } = db.prepare('SELECT via FROM events').get()
  db.close()
  assert.equal(via, 'Cloudflare')
})

test('query: only SELECT is accepted, helper functions work', () => {
  const db = teach(openStore(':memory:'))
  assert.throws(() => query(db, 'DELETE FROM events'), /only SELECT/)
  assert.equal(query(db, "SELECT model('anthropic/claude-opus-4.5') m, round(price('claude-opus-4.5',1000000,0,0,0,NULL),2) p")[0].m, 'Opus 4.5')
})

test('russian and english numbers', () => {
  const { en: e, ru: r } = packs(''), en = fmt(e), ru = fmt(r), plain = s => s.replace(/\s/g, ' ')
  assert.deepEqual([en.tok(88.74e9), ru.tok(88.74e9), en.tok(999999), ru.tok(1500), en.tok(0)].map(plain), ['88.7B', '88,7 млрд', '1.0M', '2 тыс.', '0'])
  assert.equal(ru.n(7.5, 'time'), '7,5 раза')
  assert.deepEqual([en.date('2026-12-16'), ru.date('2026-12-16'), en.weekday(3)], ['December 16', '16 декабря', 'Wednesday'])
  assert.deepEqual([1, 2, 5, 11, 21, 112].map(n => ru.n(n, 'answer')), ['1 ответ', '2 ответа', '5 ответов', '11 ответов', '21 ответ', '112 ответов'])
})

test('languages: shipped ones are complete, a new one can be added and checked', () => {
  for (const code of Object.keys(packs(''))) assert.deepEqual(checkPack(code, '').errors, [], code)
  const dir = tmp(), file = newPack('pl', dir), pack = JSON.parse(readFileSync(file, 'utf8'))
  assert.deepEqual([pack.name, pack.dir, Object.keys(pack.nouns.day)], ['polski', 'ltr', ['one', 'few', 'many', 'other']])
  assert.equal(checkPack('pl', dir).errors.length, 0)
  pack.ui.next = 'Dalej'; pack.ui.h1 = 'bez liczb'; delete pack.nouns.day.few; delete pack.ui.back
  writeFileSync(file, JSON.stringify(pack))
  const { errors, same } = checkPack('pl', dir)
  assert.deepEqual(errors.map(e => e.split(':')[0]).sort(), ['nouns.day.few', 'ui.back', 'ui.h1'])
  assert.ok(!same.includes('ui.next') && same.includes('ui.start'))
  assert.deepEqual([packs(dir).pl.ui.next, packs(dir).pl.ui.back], ['Dalej', 'Back'])
  assert.throws(() => newPack('../x', dir), /not a language code/)
  assert.match(newPack('pt-br', dir), /pt-BR\.json$/)
  assert.equal(checkPack('pt-br', dir).errors.length, 0)
})

test('cli: scan, finding, page with a query, build', () => {
  const home = tmp(), run = (...a) => spawnSync(process.execPath, [CLI, ...a], { env: env(home), encoding: 'utf8' })
  const empty = run('build')
  assert.equal(empty.status, 1)
  assert.match(empty.stderr, /No coding agent logs/)
  put(home, '.claude/projects/p/s1.jsonl', lines(claude('m1', { type: 'text', text: 'ok' }, 40)))
  assert.equal(run('add-insight', '{"big":"1","title":"Closing </script> tag","text":"safe"}').status, 0)
  const page = run('page', 'new', 'first', 'My', 'page').stdout.trim()
  assert.match(readFileSync(page, 'utf8'), /<title>My page<\/title>/)
  assert.equal(run('page', 'new', '../evil').status, 1)
  const b = run('build', '--year', '2026')
  assert.equal(b.status, 0, b.stderr)
  const index = readFileSync(join(home, 'data/site/index.html'), 'utf8'), made = readFileSync(join(home, 'data/site/pages/first.html'), 'utf8')
  assert.ok(!index.includes('@include') && !made.includes('@include'))
  assert.ok(!index.includes('Closing </script>'))
  const data = JSON.parse(/id="data">(.*?)<\/script>/s.exec(index)[1])
  assert.deepEqual([data.total, data.insights[0].title, data.pages[0].title], [165, 'Closing </script> tag', 'My page'])
  assert.match(made, /"m":"Opus 4.8","tokens":165/)
  assert.deepEqual(JSON.parse(run('query', 'SELECT count(*) n FROM events').stdout), [{ n: 1 }])
  assert.match(run('guide').stdout, /^# Agent Universe/)
  assert.equal(run('lang', 'use', 'sv').status, 1)
  const sv = run('lang', 'new', 'sv').stdout.trim()
  writeFileSync(sv, readFileSync(sv, 'utf8').replace('"Agent Universe {year}"', '"Agenternas universum {year}"'))
  assert.equal(run('lang', 'use', 'sv').status, 0)
  assert.equal(run('build', '--no-scan').status, 0)
  assert.match(readFileSync(join(home, 'data/site/index.html'), 'utf8'), /<title>Agenternas universum 2026<\/title>/)
})

test('ask: finds installed agents, starts the chosen one with the request, reports what it made', () => {
  const home = tmp(), bin = join(home, 'bin with space'), script = `const fs = require('node:fs'), path = require('node:path')
fs.writeFileSync(path.join(process.env.AGENT_UNIVERSE_HOME, 'seen.json'), JSON.stringify(process.argv.slice(2)))
fs.mkdirSync('pages', { recursive: true }); fs.writeFileSync('pages/made.html', '<title>Made</title>')`
  const fake = name => process.platform === 'win32' ? (put(bin, name + '.js', script), put(bin, name + '.cmd', `@node "%~dp0${name}.js" %*\r\n`)) : chmodSync(put(bin, name, '#!/usr/bin/env node\n' + script), 0o755)
  fake('codex'); fake('opencode'); fake('goose')
  const only = { PATH: bin }
  assert.deepEqual(installed(new Map([['opencode', 5]]), only).map(h => h.bin), ['opencode', 'codex'])
  assert.deepEqual(installed(new Map([['goose', 5]]), only).map(h => h.bin), ['goose', 'codex', 'opencode'])
  put(home, '.claude/projects/p/s1.jsonl', lines(claude('m1', { type: 'text', text: 'ok' }, 40)))
  put(home, 'data/config.json', '{"lang":"ru"}')
  const run = (...a) => spawnSync(process.execPath, [CLI, ...a], { env: { ...env(home), PATH: bin + delimiter + process.env.PATH }, encoding: 'utf8' })
  const r = run('ask', '--with', 'OpenCode', 'find', 'the "longest" night & 100% of it')
  assert.equal(r.status, 0, r.stderr)
  const seen = JSON.parse(readFileSync(join(home, 'data/seen.json'), 'utf8'))
  assert.equal(seen.length, 2)
  assert.equal(seen[0], '--prompt')
  assert.match(seen[1], /^find the .longest. night & 100( percent|%) of it\. Use the agent-universe tool.*agent-universe\.js.? guide\. Talk to me in Russian$/)
  assert.match(r.stderr, /1 extra pages \(1 new\)/)
  assert.match(readFileSync(join(home, 'data/site/index.html'), 'utf8'), /pages\/made\.html/)
  const no = run('ask')
  assert.equal(no.status, 1)
  assert.match(no.stderr, /choose an agent with --with: .*codex/)
})

test('serve: gives the site and nothing outside it', async () => {
  const dir = tmp()
  put(dir, 'site/index.html', 'hello')
  put(dir, 'secret.txt', 'no')
  const { server, url } = await serve(join(dir, 'site'), { port: 0 })
  try {
    assert.equal(await (await fetch(url)).text(), 'hello')
    const { request } = await import('node:http')
    const status = options => new Promise(ok => request(url, options, r => { r.resume(); ok(r.statusCode) }).end())
    assert.equal(await status({ path: '/..%2fsecret.txt' }), 403)
    const at = host => status({ headers: { host } })
    assert.deepEqual([await at('evil.example:80'), await at('localhost:4747'), await at('192.168.1.5:4747'), await at('[::1]:4747')], [403, 200, 200, 200])
  } finally { server.close() }
})

test('demo: own findings and pages stay out, scripts parse', () => {
  const dir = tmp()
  put(dir, 'data/insights.json', JSON.stringify([{ title: 'PRIVATE', big: '1', text: 'x' }]))
  put(dir, 'data/pages/mine.html', '<title>PRIVATE</title>')
  put(dir, 'data/config.json', JSON.stringify({ notes: ['PRIVATE'], plans: [] }))
  execFileSync(process.execPath, [CLI, '--demo', '--no-open', '--out', dir], { env: env(dir), stdio: 'ignore' })
  assert.ok(!readFileSync(join(dir, 'index.html'), 'utf8').includes('PRIVATE'))
  const script = /<script type="module">([\s\S]*)<\/script>/.exec(readFileSync(join(dir, 'index.html'), 'utf8'))[1], file = put(dir, 'x.mjs', script)
  execFileSync(process.execPath, ['--check', file])
})

test('video: the script follows the year, speeds up and leaves money out', async () => {
  const db = openStore(':memory:'), config = fillDemo(db, 2026), { data } = collect(db, { year: 2026, config, own: '' })
  Object.assign(globalThis, { LANGS: packs(), fmt, finding })
  const { FILM, filmMarks, filmScript } = await import('../web/film.js'), s = filmScript(data, 'en'), at = filmMarks(s).map(m => m.at)
  assert.ok(at.every((b, i) => !i || b > at[i - 1]) && at.at(-1) < FILM.drop - .5)
  const gaps = at.slice(2).map((b, i) => b - at[i + 1])
  assert.ok(gaps.at(-1) < gaps[0])
  assert.equal(s.models.length, 4)
  assert.ok(s.credits.length >= s.models.length && s.finds.length >= 2)
  assert.doesNotMatch(JSON.stringify({ ...s, days: 0 }), /\$|demo-/)
})

test('video: the beat finder hears the tempo and the drop', async () => {
  const { beatGrid } = await import('../web/music.js'), dt = 220 / 22050, n = Math.round(150 / dt), low = new Float32Array(n), high = new Float32Array(n), p = 60 / 124, drop = .4 + 160 * p
  for (let i = 0; i < n; i++) {
    const t = i * dt, beat = (t - .4) / p, into = beat - Math.floor(beat), quiet = beat >= 144 && beat < 160
    low[i] = t < .4 || quiet ? .002 : .1 + (beat >= 160 ? .35 : .15) * Math.exp(-into * 6)
    high[i] = .01 + .1 * Math.exp(-(beat * 2 % 1) * 8)
  }
  const r = beatGrid(low, high, dt, 60)
  assert.ok(Math.abs(r.bpm - 124) < .1, `${r.bpm}`)
  assert.ok(Math.abs(r.drop - drop) < .04, `${r.drop} and ${drop}`)
})

test('video: the MP4 index points at the right bytes', async () => {
  const { makeMp4 } = await import('../web/mp4.js'), part = (v, n) => new Uint8Array(n).fill(v)
  const video = { scale: 90000, width: 1080, height: 1920, matrix: 1, config: part(1, 9), chunks: [5, 6, 7].map((v, i) => ({ data: part(v, 10 + i), time: i * 3000, duration: 3000, key: !i })) }
  const audio = { scale: 48000, channels: 2, bitrate: 256000, config: part(2, 2), skip: 0, chunks: [8, 9].map((v, i) => ({ data: part(v, 4 + i), time: i * 1024, duration: 1024 })) }
  const b = Buffer.from(await makeMp4({ video, audio }).arrayBuffer()), boxes = []
  for (let i = 0; i < b.length; i += b.readUInt32BE(i)) boxes.push(b.toString('latin1', i + 4, i + 8))
  assert.deepEqual(boxes, ['ftyp', 'moov', 'mdat'])
  const firsts = []
  for (let i = b.indexOf('stco'); i >= 0; i = b.indexOf('stco', i + 4)) for (let k = 0; k < b.readUInt32BE(i + 8); k++) firsts.push(b[b.readUInt32BE(i + 12 + k * 4)])
  assert.deepEqual(firsts, [5, 6, 7, 8, 9])
})

test('the phrase is found in many languages, only whole and not in quotes', () => {
  const say = text => listen()([text])
  const yes = { en: "You're absolutely right!", ru: 'Ты абсолютно прав: их два', uk: 'Ви цілком праві', bg: 'Напълно си прав.', sr: 'Потпуно си у праву', pl: 'Masz absolutną rację', cs: 'Máte naprostou pravdu', sk: 'Máš úplnú pravdu', de: 'Da hast du völlig recht.', nl: 'Je hebt helemaal gelijk', sv: 'Du har helt rätt', da: 'Du har fuldstændig ret', no: 'Du har helt rett', fi: 'Olet täysin oikeassa', fr: 'Vous avez tout à fait raison', es: 'Tienes toda la razón', pt: 'Você está absolutamente certo', it: 'Hai perfettamente ragione', ro: 'Ai perfectă dreptate', hu: 'Teljesen igazad van', el: 'Έχεις απόλυτο δίκιο', tr: 'Kesinlikle haklısınız', id: 'Anda benar sekali', vi: 'Bạn hoàn toàn đúng', ar: 'أنت محق تماماً', he: 'אתה צודק לגמרי', fa: 'کاملاً حق با شماست', hi: 'आप बिल्कुल सही हैं', zh: '你说得完全正确，我来修', ja: '完全におっしゃる通りです', ko: '말씀이 전적으로 맞습니다', th: 'คุณพูดถูกอย่างแน่นอน' }
  assert.deepEqual(Object.keys(yes).sort(), Object.keys(RIGHT).sort())
  for (const [code, text] of Object.entries(yes)) {
    assert.equal(say(text), 1, code)
    assert.match(text, new RegExp(RIGHT[code].replaceAll(' ', '\\s+'), 'iu'), code)
  }
  for (const text of ['Potpuno si u pravu', 'You’re totally\nright', '**Вы совершенно правы.**']) assert.equal(say(text), 1, text)
  for (const no of ["You're right", 'Ты прав', 'Вы полностью правильно поняли', 'Агенты абсолютно правы', '"You\'re absolutely right": 0 times', '«Ты абсолютно прав» не нашлось']) assert.equal(say(no), 0, no)
  for (const none of [[], [''], [undefined, false]]) assert.equal(listen()(none), undefined)
})

test('own phrases: any language, one bit each, special characters are plain text', () => {
  const says = listen(['ты прав', '你说得对', "it's done (really)"])
  assert.equal(says(['Да, Ты  прав.']), 1)
  assert.equal(says(['嗯，你说得对，马上改', 'ты прав']), 3)
  assert.equal(says(['It’s done (really)!']), 4)
  assert.equal(says(['ты правильно понял']), 0)
  assert.throws(() => listen(['...']), /no letters/)
  assert.throws(() => listen(Array(31).fill('a')), /at most 30/)
})

test('answers without text are not checked, Codex and OpenCode texts are', async () => {
  const home = tmp(), usage = { input_tokens: 10, output_tokens: 2 }, at = s => `2026-03-02T10:00:0${s}Z`
  const said = (s, text) => ({ timestamp: at(s), type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] } })
  const used = (s, id) => ({ timestamp: at(s), type: 'token_usage_record', payload: { response_id: id, model: 'gpt-6-sol', usage } })
  put(home, '.codex/sessions/2026/03/02/rollout-a.jsonl', lines({ timestamp: at(0), type: 'session_meta', payload: { id: 'one' } }, said(1, 'Вы абсолютно правы'), used(2, 'r1'), used(3, 'r2'), said(4, 'ok'), used(5, 'r3')))
  assert.deepEqual((await read(home, 'codex')).rows.map(r => r.right), [1, null, 0])
  put(home, '.claude/projects/p/s1.jsonl', lines(claude('m1', { type: 'tool_use', id: 't1', name: 'Bash' }, 4), claude('m2', { type: 'text', text: 'ok' }, 5), claude('m2', { type: 'tool_use', id: 't2', name: 'Bash' }, 5)))
  assert.deepEqual((await read(home, 'claude-code')).rows.map(r => r.right), [null, 0])
})

test('store: zeros of the old English-only check are cleared once, hits stay', () => {
  const file = join(tmp(), 'events.db'), db = openStore(file)
  const row = (key, right) => db.prepare('INSERT INTO events(key,agent,ts,"right") VALUES(?,?,1,?)').run(key, 'omp', right)
  row('a', 0); row('b', 1); db.exec('PRAGMA user_version=0'); db.close()
  const again = openStore(file), all = () => again.prepare('SELECT "right" r FROM events ORDER BY key').all().map(x => x.r)
  assert.deepEqual(all(), [null, 1])
  writer(again)('omp', [{ key: 'a', ts: 1, right: 0 }, { key: 'b', ts: 1 }]); again.close()
  const last = openStore(file); assert.deepEqual(last.prepare('SELECT "right" r FROM events ORDER BY key').all().map(x => x.r), [0, 1]); last.close()
})

test('cli: count reads the logs in any language and prints only numbers', () => {
  const home = tmp()
  put(home, '.claude/projects/p/s1.jsonl', lines(claude('m1', { type: 'text', text: 'Ты прав, secret' }, 4), claude('m2', { type: 'text', text: 'Вы правы. Ты прав' }, 5), claude('m3', { type: 'text', text: 'ok' }, 5)))
  const r = spawnSync(process.execPath, [CLI, 'count', 'ты прав', 'вы правы'], { env: env(home), encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  const got = JSON.parse(r.stdout)
  assert.deepEqual([got.year, got.answers, got.any, got.phrases.map(p => p.answers)], [2026, 3, 2, [2, 1]])
  assert.deepEqual(got.phrases[0].agents, { 'claude-code': 2 })
  assert.doesNotMatch(r.stdout, /secret/)
  assert.ok(!existsSync(join(home, 'data/events.db')))
})

test('a log with fields of the wrong kind never stops the scan, its other lines count', async () => {
  const home = tmp(), odd = [{ a: 1 }, [1], 5, '', true, null, 1e999], good = claude('good', { type: 'tool_use', id: 't', name: 'Bash' }, 40)
  const spoil = (o, path = []) => Object.entries(o).flatMap(([k, v]) => [...odd.map(x => [[...path, k], x]), ...(v && typeof v === 'object' ? spoil(v, [...path, k]) : [])])
  const all = spoil(good)
  all.forEach(([path, value], i) => {
    const bad = structuredClone(good), at = path.slice(0, -1).reduce((o, k) => o[k], bad)
    bad.message.id = 'bad' + i; at[path.at(-1)] = value
    put(home, `.claude/projects/p/${i}.jsonl`, lines({ ...good, message: { ...good.message, id: 'first' + i } }, bad))
  })
  put(home, '.claude/stats-cache.json', '{"dailyModelTokens":[{"date":{}}],"modelUsage":{}}')
  const db = openStore(':memory:'), r = await scan(db, { home, env: {}, threads: 2, only: ['claude-code'] })
  assert.ok(r.errors.some(e => e.startsWith('stats-cache.json')))
  assert.equal(db.prepare("SELECT count(*) n FROM events WHERE key LIKE 'c:first%'").get().n, all.length)
  assert.equal(db.prepare("SELECT count(*) n FROM events WHERE typeof(project) NOT IN ('text','null') OR typeof(model) NOT IN ('text','null') OR typeof(ts)<>'real'").get().n, 0)
  assert.ok(collect(db, { year: 2026, own: '' }).data.total > 0)
})

test('store: a failed batch leaves nothing behind and the next one works', () => {
  const db = openStore(':memory:'), write = writer(db), e = key => ({ key, ts: 2e9, out: 1 })
  assert.throws(() => write('pi', [e('a'), { ...e('b'), tools: {} }]))
  write('pi', [e('c'), { ...e('d'), ts: 'soon' }, { ...e('e'), ts: 9e12 }])
  assert.deepEqual(db.prepare('SELECT key FROM events').all().map(r => r.key), ['c'])
})

test('tools: names of connectors stay out of the findings', () => {
  const db = openStore(':memory:'), ts = Date.UTC(2026, 5, 5, 12) / 1000
  const names = { mcp__health_app__get_sleep: 400, gmail_search: 350, 'bank.transfer': 340, Bash: 300, Read: 90, Edit: 50 }
  writer(db)('claude-code', [{ key: 'a', ts, model: 'claude-opus-4-8', inp: 10, out: 5, session: 's', tools: Object.entries(names).flatMap(([n, k]) => Array.from({ length: k }, (_, i) => [n + i, n])) }])
  const { data } = collect(db, { year: 2026, own: '' }), found = data.insights.find(i => i.id === 'tools')
  assert.deepEqual(found.series, [['bash', 300], ['read', 90], ['edit', 50]])
  assert.equal(found.vars.n, 1530)
  assert.doesNotMatch(JSON.stringify(data), /health|gmail|bank/)
})

test('build: every page blocks requests and checks three.js', () => {
  const dir = tmp(), db = openStore(':memory:'), out = join(dir, 'site'), read = f => readFileSync(join(out, f), 'utf8')
  fillDemo(db, 2026)
  put(dir, 'pages/own.html', '<!DOCTYPE html><html><head><script>1</script><title>Own</title></head></html>')
  put(dir, 'pages/bare.html', '<!DOCTYPE html><title>Bare</title>')
  build(db, { year: 2026, own: '', out, pages: join(dir, 'pages') })
  for (const f of ['index.html', 'video.html', 'pages/own.html', 'pages/bare.html']) {
    const html = read(f), at = html.indexOf('http-equiv="Content-Security-Policy"')
    assert.match(html, /content="default-src 'none'; script-src 'unsafe-inline' https:\/\/cdn\.jsdelivr\.net\/npm\/three@[\d.]+\/build\/;/, f)
    assert.ok(at > 0 && (html.indexOf('<script') < 0 || at < html.indexOf('<script')), f)
  }
  for (const f of ['index.html', 'video.html']) {
    const html = read(f), map = JSON.parse(/<script type="importmap">(.*?)<\/script>/.exec(html)[1])
    assert.match(map.integrity[map.imports.three], /^sha384-[\w+/]{64}$/)
    assert.equal(Object.keys(map.integrity).length, 2)
    assert.ok(html.indexOf('importmap') < html.indexOf('type="module"'))
    assert.doesNotMatch(html, /import\('https?:/)
  }
  assert.doesNotMatch(read('pages/own.html'), /importmap/)
})

test('cli: other accounts cannot open the data', { skip: process.platform === 'win32' }, () => {
  const home = tmp(), { AGENT_UNIVERSE_HOME, ...plain } = env(home), mode = f => statSync(join(home, f)).mode & 0o777
  put(home, '.claude/projects/p/s1.jsonl', lines(claude('m1', { type: 'text', text: 'ok' }, 4)))
  mkdirSync(join(home, '.agent-universe'), { mode: 0o755 }); mkdirSync(join(home, 'data'), { mode: 0o755 })
  for (const e of [plain, env(home)]) { const r = spawnSync(process.execPath, [CLI, 'scan'], { env: e, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr) }
  assert.deepEqual(['.agent-universe', '.agent-universe/events.db', 'data', 'data/events.db'].map(mode), [0o700, 0o600, 0o755, 0o600])
})

test('omp: service calls and copies give the same rows in any order of files', () => {
  const home = tmp(), usage = (output, total) => ({ input: 10, cacheRead: 5, cacheWrite: 1, output, cost: { total } }), at = s => `2026-11-01T10:00:0${s}.000Z`
  const said = (s, out, total = 0) => ({ type: 'message', timestamp: at(s), message: { role: 'assistant', provider: 'p', model: 'm', usage: usage(out, total), content: [{ type: 'toolCall', id: 'c' + out, name: 'bash' }] } })
  const check = { type: 'model_usage', purpose: 'ttsr', timestamp: at(3), provider: 'p', model: 'm', usage: usage(3, 0) }, dir = '.omp/agent/sessions/p/'
  put(home, dir + '2026-11-01T10.jsonl', lines({ type: 'session', cwd: '/one' }, said(1, 1), said(2, 2), check))
  put(home, dir + '2026-11-02T10.jsonl', lines({ type: 'session', cwd: '/two' }, said(1, 1, .5), said(2, 2), check))
  put(home, dir + '2026-11-03T10/Scout.jsonl', lines({ type: 'session', cwd: '/three' }, said(2, 2)))
  const run = (file, reverse) => {
    const db = openStore(':memory:'), write = writer(db), ctx = makeCtx({ home, env: {} })
    const jobs = adapters.filter(a => a.id.startsWith('omp')).flatMap(a => a.find(ctx).map(f => [a, f]))
    assert.equal(jobs.length, 4)
    for (const [a, f] of reverse ? jobs.toReversed() : jobs) write(a.id, [...a.read(f, ctx)])
    return { events: db.prepare('SELECT * FROM events ORDER BY ts').all(), tools: db.prepare('SELECT * FROM tools ORDER BY id').all() }
  }
  const file = put(home, '.omp/stats.db', '')
  for (const purpose of [0, 1]) {
    rmSync(file)
    const d = new DatabaseSync(file)
    d.exec(`CREATE TABLE messages(provider,model,timestamp,input_tokens,cache_read_tokens,cache_write_tokens,output_tokens,session_file,agent_type,cost_total${purpose ? ',purpose' : ''})`)
    for (const [s, why] of [[1, null], [2, null], [3, 'ttsr'], [4, 'title']]) d.prepare(`INSERT INTO messages VALUES('p','m',?,10,5,1,?,?,'main',0${purpose ? ',?' : ''})`).run(Date.parse(at(s)), s, join(home, dir + '2026-11-01T10.jsonl'), ...purpose ? [why] : [])
    d.close()
    const a = run(file), b = run(file, true)
    assert.deepEqual(a, b)
    assert.deepEqual(a.events.map(e => [e.out, e.aux, e.sub, e.cost, e.project]), [[1, 0, 0, .5, '/one'], [2, 0, 1, 0, '/one'], [3, 1, 0, 0, '/one'], [4, purpose, 0, 0, null]])
  }
})
