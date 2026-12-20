import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { zstdCompressSync } from 'node:zlib'
import { makeCtx } from '../src/ctx.js'
import crush from '../src/adapters/crush.js'
import goose from '../src/adapters/goose.js'
import cline from '../src/adapters/cline.js'
import zed from '../src/adapters/zed.js'
import mux from '../src/adapters/mux.js'
import augment from '../src/adapters/augment.js'
import codebuff from '../src/adapters/codebuff.js'
import junie from '../src/adapters/junie.js'

const home = () => mkdtempSync(join(tmpdir(), 'au-b-'))
const ctxOf = h => makeCtx({ home: h, env: {}, os: 'darwin' })
const put = (path, data) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data)); return path }
const lines = (...a) => a.map(x => JSON.stringify(x)).join('\n') + '\n'
const adapter = id => [...crush, ...goose, ...cline, ...zed, ...mux, ...augment, ...codebuff, ...junie].find(a => a.id === id)
const readAll = (a, ctx, paths = a.find(ctx)) => paths.flatMap(p => [...a.read(p, ctx)])
const sqlite = (path, ...sql) => {
  mkdirSync(dirname(path), { recursive: true })
  const d = new DatabaseSync(path)
  for (const s of sql) typeof s === 'string' ? d.exec(s) : d.prepare(s[0]).run(...s.slice(1))
  d.close()
  return path
}
const pick = (e, ...k) => Object.fromEntries(k.map(x => [x, e[x]]))

test('crush: one cost event per root session, subagent sessions are not counted twice', () => {
  const h = home(), proj = join(h, 'work/app')
  put(join(h, '.local/share/crush/projects.json'), { projects: [{ path: proj, data_dir: '.crush' }, { path: join(h, 'gone'), data_dir: '.crush' }, 7] })
  const db = sqlite(join(proj, '.crush/crush.db'),
    'CREATE TABLE sessions (id TEXT, parent_session_id TEXT, cost REAL, created_at INTEGER, updated_at INTEGER)',
    'CREATE TABLE messages (id TEXT, session_id TEXT, role TEXT, model TEXT, provider TEXT, created_at INTEGER)',
    ['INSERT INTO sessions VALUES (?,?,?,?,?)', 's1', null, 0.25, 1790000000, 1790000100],
    ['INSERT INTO sessions VALUES (?,?,?,?,?)', 's2', 's1', 0.1, 1790000010, 1790000020],
    ['INSERT INTO sessions VALUES (?,?,?,?,?)', 's3', null, 0, 1790000000, 1790000000],
    ['INSERT INTO messages VALUES (?,?,?,?,?,?)', 'm1', 's1', 'assistant', 'old-model', 'prov', 1],
    ['INSERT INTO messages VALUES (?,?,?,?,?,?)', 'm2', 's1', 'assistant', 'crush-m', 'prov', 2])
  const ctx = ctxOf(h), a = adapter('crush')
  assert.deepEqual(a.find(ctx), [db])
  const ev = readAll(a, ctx)
  assert.equal(ev.length, 1)
  assert.deepEqual(pick(ev[0], 'key', 'ts', 'model', 'provider', 'cost', 'session'),
    { key: 'crush:s1', ts: 1790000100, model: 'crush-m', provider: 'prov', cost: 0.25, session: 's1' })
  const copy = join(h, 'copy.db'); copyFileSync(db, copy)
  assert.equal([...a.read(copy, ctx)][0].key, ev[0].key)
})

test('goose: ledger rows per response plus the uncovered rest of the session totals', () => {
  const h = home(), cfg = '{"model_name":"goose-m","context_limit":1}'
  const db = sqlite(join(h, '.local/share/goose/sessions/sessions.db'),
    `CREATE TABLE sessions (id TEXT, model_config_json TEXT, provider_name TEXT, created_at TEXT, total_tokens INTEGER, input_tokens INTEGER, output_tokens INTEGER,
      accumulated_total_tokens INTEGER, accumulated_input_tokens INTEGER, accumulated_output_tokens INTEGER)`,
    `CREATE TABLE usage_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, created_timestamp INTEGER, model TEXT,
      input_tokens INTEGER, output_tokens INTEGER, total_tokens INTEGER, cost_source TEXT)`,
    ['INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?)', 's1', cfg, 'prov', '2026-07-01 12:00:00', 0, 0, 0, 1250, 1000, 200],
    ['INSERT INTO usage_ledger (session_id, created_timestamp, model, input_tokens, output_tokens, total_tokens, cost_source) VALUES (?,?,?,?,?,?,?)', 's1', 1790000000, 'ledger-m', 400, 80, 500, null],
    ['INSERT INTO usage_ledger (session_id, created_timestamp, model, input_tokens, output_tokens, total_tokens, cost_source) VALUES (?,?,?,?,?,?,?)', 's1', 1790000060, null, 300, 60, 360, null],
    ['INSERT INTO usage_ledger (session_id, created_timestamp, model, input_tokens, output_tokens, total_tokens, cost_source) VALUES (?,?,?,?,?,?,?)', 's1', 1790000070, 'ledger-m', 300, 60, 390, 'carried_forward'])
  const ctx = ctxOf(h), a = adapter('goose')
  const ev = readAll(a, ctx), by = Object.fromEntries(ev.map(e => [e.key, e]))
  assert.equal(ev.length, 3)
  assert.deepEqual(pick(by['goose:s1:1'], 'model', 'provider', 'ts', 'inp', 'out'), { model: 'ledger-m', provider: 'prov', ts: 1790000000, inp: 400, out: 100 })
  assert.deepEqual(pick(by['goose:s1:2'], 'model', 'inp', 'out'), { model: 'goose-m', inp: 300, out: 60 })
  assert.deepEqual(pick(by['goose:s1:rest'], 'model', 'inp', 'out'), { model: 'goose-m', inp: 300, out: 90 })
  assert.equal(by['goose:s1:rest'].ts, Date.UTC(2026, 6, 1, 12) / 1000)
  const legacy = join(h, '.local/share/Block/goose/sessions/sessions.db'); mkdirSync(dirname(legacy), { recursive: true }); copyFileSync(db, legacy)
  assert.equal(a.find(ctx).length, 2)
  assert.deepEqual(readAll(a, ctx).map(e => e.key).sort(), [...ev.map(e => e.key), ...ev.map(e => e.key)].sort())
})

test('goose: older database without usage_ledger gives one event with the session totals', () => {
  const h = home()
  sqlite(join(h, '.local/share/goose/sessions/sessions.db'),
    `CREATE TABLE sessions (id TEXT, model_config_json TEXT, provider_name TEXT, created_at TEXT, total_tokens INTEGER, input_tokens INTEGER, output_tokens INTEGER,
      accumulated_total_tokens INTEGER, accumulated_input_tokens INTEGER, accumulated_output_tokens INTEGER)`,
    ['INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?)', 's9', '{"model_name":"g2"}', null, null, 300, 200, 100, null, null, null],
    ['INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?)', 's8', null, null, null, 5, 5, 5, null, null, null])
  const ev = readAll(adapter('goose'), ctxOf(h))
  assert.deepEqual(ev.map(e => pick(e, 'key', 'model', 'inp', 'out')), [{ key: 'goose:s9:rest', model: 'g2', inp: 200, out: 100 }])
})

const req = (ts, p, extra = {}) => ({ type: 'say', say: 'api_req_started', ts, text: JSON.stringify(p), ...extra })

test('cline, roo, kilo-vscode: tasks layout, cache subtracted from input only for roo and kilo', () => {
  const h = home(), gs = ext => join(h, 'Library/Application Support/Code/User/globalStorage', ext, 'tasks')
  const full = { tokensIn: 1000, tokensOut: 10, cacheReads: 600, cacheWrites: 100, cost: 0.5, apiProtocol: 'anthropic' }
  const newTs = 1789022955199, oldTs = 1700000000000
  for (const ext of ['saoudrizwan.claude-dev', 'rooveterinaryinc.roo-cline', 'kilocode.kilo-code']) {
    put(join(gs(ext), 't1/ui_messages.json'), [
      { type: 'say', say: 'text', ts: 1, text: 'hello' },
      req(newTs, full, { modelInfo: { modelId: 'cl-a', providerId: 'pv' } }),
      req(newTs, full, { modelInfo: { modelId: 'cl-a', providerId: 'pv' } }),
      req(oldTs, full),
      req(oldTs + 1, { ...full, apiProtocol: 'openai' }),
      req(oldTs + 2, { tokensIn: 0, tokensOut: 0 }),
      req(oldTs + 3, 'not json'),
    ])
    put(join(gs(ext), 't1/api_conversation_history.json'), '[{"content":"<model>first-model</model>"},{"content":"<environment_details>\\n<model>hist-model</model>"}]')
  }
  const ctx = ctxOf(h)
  const run = id => readAll(adapter(id), ctx)
  const c = run('cline'), r = run('roo'), k = run('kilo-vscode')
  assert.equal(c.length, 4)
  assert.deepEqual(c.map(e => e.inp), [1000, 1000, 1000, 1000])
  assert.deepEqual(c.map(e => pick(e, 'cr', 'cw', 'out', 'cost', 'session')).at(0), { cr: 600, cw: 100, out: 10, cost: 0.5, session: 't1' })
  assert.deepEqual(r.map(e => e.inp), [300, 300, 1000, 300])
  assert.deepEqual(k.map(e => e.inp), [300, 300, 1000, 300])
  assert.deepEqual(r.map(e => e.model), ['cl-a', 'cl-a', 'hist-model', 'hist-model'])
  assert.equal(r[0].provider, 'pv')
  assert.equal(r[0].key, r[1].key)
  assert.equal(r[0].key, `roo:t1:${newTs}`)
  assert.equal(r[0].ts, newTs / 1000)
  assert.equal(k[0].key, `kilo-vscode:t1:${newTs}`)
})

test('zed: per-request usage, the cumulative remainder, zstd and plain json blobs', () => {
  const h = home(), u = (i, o, cr, cw) => ({ input_tokens: i, output_tokens: o, cache_read_input_tokens: cr, cache_creation_input_tokens: cw })
  const t1 = { model: { provider: 'zed.dev', model: 'zed-m' }, request_token_usage: { r1: u(100, 20, 50, 5), r2: u(10, 2, 0, 0) },
    cumulative_token_usage: u(400, 70, 200, 20) }
  const t2 = { imported: true, model: { provider: 'zed.dev', model: 'zed-m' }, cumulative_token_usage: u(9, 9, 9, 9) }
  const t3 = { model: { provider: 'openai-subscribed', model: 'o-m' }, cumulative_token_usage: u(30, 4, 0, 0) }
  const row = 'INSERT INTO threads VALUES (?,?,?,?,?)'
  const db = sqlite(join(h, 'Library/Application Support/Zed/threads/threads.db'),
    'CREATE TABLE threads (id TEXT, updated_at TEXT, created_at TEXT, data_type TEXT, data BLOB)',
    [row, 'a', '2026-07-01T10:00:00Z', '2026-07-01T09:00:00Z', 'zstd', zstdCompressSync(Buffer.from(JSON.stringify(t1)))],
    [row, 'b', '2026-07-01T10:00:00Z', null, 'json', Buffer.from(JSON.stringify(t2))],
    [row, 'c', '2026-07-02T10:00:00Z', null, 'json', Buffer.from(JSON.stringify(t3))])
  const ctx = ctxOf(h), z = adapter('zed')
  assert.deepEqual(z.find(ctx), [db])
  const ev = readAll(z, ctx), by = Object.fromEntries(ev.map(e => [e.key, e]))
  assert.deepEqual(Object.keys(by).sort(), ['zed:a:r1', 'zed:a:r2', 'zed:a:rest', 'zed:c:rest'])
  assert.deepEqual(pick(by['zed:a:r1'], 'inp', 'out', 'cr', 'cw', 'model', 'provider', 'session'), { inp: 100, out: 20, cr: 50, cw: 5, model: 'zed-m', provider: 'zed.dev', session: 'a' })
  assert.deepEqual(pick(by['zed:a:rest'], 'inp', 'out', 'cr', 'cw'), { inp: 290, out: 48, cr: 150, cw: 15 })
  assert.equal(by['zed:a:r1'].ts, Date.UTC(2026, 6, 1, 9) / 1000)
  assert.deepEqual(pick(by['zed:c:rest'], 'inp', 'out', 'ts'), { inp: 30, out: 4, ts: Date.UTC(2026, 6, 2, 10) / 1000 })
  const copy = join(h, 'copy.db'); copyFileSync(db, copy)
  assert.deepEqual([...z.read(copy, ctx)].map(e => e.key), ev.map(e => e.key))
})

test('mux: one event per model with session totals, reasoning added to output', () => {
  const h = home(), b = (tokens, cost_usd = 0) => ({ tokens, cost_usd })
  const file = put(join(h, '.mux/sessions/ws1/session-usage.json'), { version: 1, lastRequest: { model: 'x', timestamp: 1790000000000 }, byModel: {
    'anthropic:claude-x': { input: b(100, 0.01), cached: b(5000, 0.05), cacheCreate: b(200, 0.02), output: b(300, 0.03), reasoning: b(40, 0.04) },
    'plain-model': { input: b(7), output: b(3) },
    'anthropic:idle': { input: b(0), output: b(0) },
  } })
  const ctx = ctxOf(h), a = adapter('mux')
  assert.deepEqual(a.find(ctx), [file])
  const ev = readAll(a, ctx)
  assert.equal(ev.length, 2)
  assert.deepEqual(pick(ev[0], 'key', 'model', 'provider', 'inp', 'cr', 'cw', 'out', 'ts', 'session'),
    { key: 'mux:ws1:anthropic:claude-x', model: 'claude-x', provider: 'anthropic', inp: 100, cr: 5000, cw: 200, out: 340, ts: 1790000000, session: 'ws1' })
  assert.ok(Math.abs(ev[0].cost - 0.15) < 1e-9)
  assert.deepEqual(pick(ev[1], 'key', 'model', 'provider', 'inp', 'out', 'cost'), { key: 'mux:ws1:plain-model', model: 'plain-model', provider: undefined, inp: 7, out: 3, cost: undefined })
  assert.deepEqual(readAll(a, ctx).map(e => e.key), ev.map(e => e.key))
})

test('augment: completed turns only, last usage node wins, forked copy gives the same keys', () => {
  const h = home(), usage = (i, o, cr, cw) => ({ token_usage: { input_tokens: i, output_tokens: o, cache_read_input_tokens: cr, cache_creation_input_tokens: cw } })
  const session = { sessionId: 'sess-1', agentState: { modelId: 'aug-default' }, chatHistory: [
    { completed: true, finishedAt: '2026-07-01T12:01:00.000Z', sequenceId: 1, exchange: { model_id: 'aug-m', request_id: 'req-1', response_nodes: [{ type: 1 }, usage(5, 1, 0, 0), usage(1000, 50, 200, 7)] } },
    { completed: false, finishedAt: '2026-07-01T12:02:00.000Z', exchange: { request_id: 'req-2', response_nodes: [usage(1, 1, 1, 1)] } },
    { completed: true, finishedAt: '2026-07-01T12:03:00.000Z', sequenceId: 3, exchange: { response_nodes: [usage(400, 100, 800, 0)] } },
    { completed: true, exchange: { response_nodes: [{ type: 1 }] } },
  ] }
  const p1 = put(join(h, '.augment/sessions/sess-1.json'), session), p2 = put(join(h, '.augment/sessions/sess-1-fork.json'), session)
  const ctx = ctxOf(h), a = adapter('augment')
  assert.deepEqual(a.find(ctx), [p2, p1])
  const ev = [...a.read(p1, ctx)]
  assert.equal(ev.length, 2)
  assert.deepEqual(pick(ev[0], 'key', 'model', 'inp', 'out', 'cr', 'cw', 'ts', 'session'),
    { key: 'augment:sess-1:req-1', model: 'aug-m', inp: 1000, out: 50, cr: 200, cw: 7, ts: Date.UTC(2026, 6, 1, 12, 1) / 1000, session: 'sess-1' })
  assert.deepEqual(pick(ev[1], 'key', 'model', 'inp', 'out', 'cr'), { key: 'augment:sess-1:3', model: 'aug-default', inp: 400, out: 100, cr: 800 })
  assert.deepEqual([...a.read(p2, ctx)].map(e => e.key), ev.map(e => e.key))
})

test('codebuff: assistant messages with usage, OpenAI style prompt tokens lose their cached part', () => {
  const h = home(), chat = '2025-12-14T10-00-00.000Z'
  const asst = { variant: 'ai', id: 'msg-1', timestamp: '2025-12-14T10:05:00.000Z', metadata: { model: 'cb-m', usage: { inputTokens: 100, outputTokens: 20, cacheReadInputTokens: 30, cacheCreationInputTokens: 4 } } }
  const file = put(join(h, '.config/manicode/projects/proj/chats', chat, 'chat-messages.json'), [
    { variant: 'user', content: 'hi', metadata: { usage: { inputTokens: 999 } } },
    asst, { ...asst },
    { role: 'assistant', metadata: { codebuff: { usage: { model: 'cb-o', prompt_tokens: 500, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 200 } } } } },
    { variant: 'ai', metadata: {} },
  ])
  put(join(h, '.config/manicode-dev/projects/p2/chats', chat, 'chat-messages.json'), [])
  const ctx = ctxOf(h), a = adapter('codebuff')
  assert.equal(a.find(ctx).length, 2)
  const ev = [...a.read(file, ctx)]
  assert.equal(ev.length, 3)
  assert.deepEqual(pick(ev[0], 'key', 'model', 'inp', 'out', 'cr', 'cw', 'ts', 'session'),
    { key: 'codebuff:msg-1', model: 'cb-m', inp: 100, out: 20, cr: 30, cw: 4, ts: Date.UTC(2025, 11, 14, 10, 5) / 1000, session: `proj/${chat}` })
  assert.equal(ev[1].key, ev[0].key)
  assert.deepEqual(pick(ev[2], 'key', 'model', 'inp', 'out', 'cr', 'ts'),
    { key: `codebuff:proj/${chat}:3`, model: 'cb-o', inp: 300, out: 50, cr: 200, ts: Date.UTC(2025, 11, 14, 10) / 1000 })
})

test('junie: usage rows from LlmResponseMetadataEvent, replayed events keep the same key', () => {
  const h = home()
  const ev1 = { timestampMs: 1790000000000, event: { agentEvent: { kind: 'LlmResponseMetadataEvent', modelUsage: [
    { model: 'junie-m', provider: 'prov', inputTokens: 100, outputTokens: 50, cacheInputTokens: 10, cacheCreateTokens: 5, reasoningTokens: 7, cost: 0.02 },
    { model: 'junie-n', inputTokens: 8, outputTokens: 2 }, { model: 'junie-z', inputTokens: 0 }] } } }
  const file = put(join(h, '.junie/sessions/session-250622-101010/events.jsonl'),
    lines({ kind: 'UserPromptEvent', text: 'LlmResponseMetadataEvent' }, ev1, ev1, { timestampMs: 1790000005000, event: { agentEvent: { kind: 'AgentStateUpdatedEvent', note: 'LlmResponseMetadataEvent' } } }))
  const ctx = ctxOf(h), a = adapter('junie')
  assert.deepEqual(a.find(ctx), [file])
  const ev = [...a.read(file, ctx)]
  assert.equal(ev.length, 4)
  assert.deepEqual(pick(ev[0], 'model', 'provider', 'inp', 'cr', 'cw', 'out', 'cost', 'ts', 'session'),
    { model: 'junie-m', provider: 'prov', inp: 100, cr: 10, cw: 5, out: 57, cost: 0.02, ts: 1790000000, session: 'session-250622-101010' })
  assert.deepEqual(pick(ev[1], 'model', 'inp', 'out'), { model: 'junie-n', inp: 8, out: 2 })
  assert.equal(ev[2].key, ev[0].key)
  assert.equal(ev[3].key, ev[1].key)
  assert.notEqual(ev[0].key, ev[1].key)
})
