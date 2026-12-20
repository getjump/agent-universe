import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { zstdCompressSync } from 'node:zlib'
import { makeCtx } from '../src/ctx.js'
import amp from '../src/adapters/amp.js'
import copilot from '../src/adapters/copilot.js'
import droid from '../src/adapters/droid.js'
import gemini from '../src/adapters/gemini.js'
import grok from '../src/adapters/grok.js'
import kimi from '../src/adapters/kimi.js'
import openclaw from '../src/adapters/openclaw.js'
import qwen from '../src/adapters/qwen.js'
import vibe from '../src/adapters/vibe.js'

const T = Date.parse('2026-01-02T03:04:05Z') / 1000

function setup() {
  const home = mkdtempSync(join(tmpdir(), 'au-test-'))
  const put = (rel, data) => {
    const p = join(home, rel)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, typeof data === 'string' ? data : JSON.stringify(data))
    return p
  }
  const lines = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n'
  return { home, put, lines, ctx: makeCtx({ home, env: {}, os: 'darwin' }), done: () => rmSync(home, { recursive: true, force: true }) }
}

function run(adapters, ctx) {
  assert.equal(adapters.length, 1)
  const [a] = adapters
  return a.find(ctx).flatMap(p => [...a.read(p, ctx)])
}

const nums = e => [e.inp ?? 0, e.cr ?? 0, e.cw ?? 0, e.out ?? 0]
const byKey = events => new Map(events.map(e => [e.key, e]))

test('gemini: json chat and jsonl chat, cached tokens subtracted only when input includes them', () => {
  const s = setup()
  const chat = { sessionId: 'g1', messages: [
    { id: 'u', type: 'user' },
    { id: 'm1', type: 'gemini', timestamp: '2026-01-02T03:04:05Z', model: 'gemini-x', tokens: { input: 1000, cached: 400, output: 50, thoughts: 20, tool: 10, total: 1080 } },
    { id: 'm2', type: 'gemini', model: 'gemini-x', tokens: { input: 100, cached: 40, output: 5, total: 145 } },
  ] }
  s.put('.gemini/tmp/h1/chats/session-1.json', chat)
  s.put('.gemini/tmp/h2/chats/session-1.json', chat)
  s.put('.gemini/tmp/h3/chats/session-2.jsonl', s.lines([
    { sessionId: 'g2', projectHash: 'x' },
    { id: 'a', type: 'gemini', model: 'gemini-y', timestamp: '2026-01-02T03:04:05Z', tokens: { input: 10, output: 2, total: 12 } },
    { id: 'a', type: 'gemini', model: 'gemini-y', timestamp: '2026-01-02T03:04:05Z', tokens: { input: 10, output: 9, total: 19 } },
  ]))
  const ev = run(gemini, s.ctx)
  const m = byKey(ev)
  assert.equal(ev.length, 5)
  const [m1a, m1b] = ev.filter(e => e.key === 'gemini:g1:m1')
  assert.deepEqual(nums(m1a), [610, 400, 0, 70])
  assert.deepEqual(m1a, m1b)
  assert.equal(m1a.model, 'gemini-x')
  assert.equal(m1a.ts, T)
  assert.deepEqual(nums(m.get('gemini:g1:m2')), [100, 40, 0, 5])
  assert.deepEqual(nums(m.get('gemini:g2:a')), [10, 0, 0, 9])
  assert.equal(new Set(ev.map(e => e.key)).size, 3)
  s.done()
})

test('qwen: cached prompt subtracted, thoughts counted once', () => {
  const s = setup()
  const rows = [
    { type: 'assistant', uuid: 'u1', sessionId: 'q1', model: 'qwen3-coder', timestamp: '2026-01-02T03:04:05Z', cwd: '/w', usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 30, thoughtsTokenCount: 10, cachedContentTokenCount: 40, totalTokenCount: 130 } },
    { type: 'user', uuid: 'u2', sessionId: 'q1' },
    { type: 'assistant', uuid: 'u3', sessionId: 'q1', model: 'qwen3-coder', usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 20, thoughtsTokenCount: 5, totalTokenCount: 75 } },
    { type: 'assistant', uuid: 'u4', sessionId: 'q1', model: 'qwen3-coder', usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4, thoughtsTokenCount: 3, totalTokenCount: 0 } },
  ]
  s.put('.qwen/projects/proj/chats/c1.jsonl', s.lines(rows))
  s.put('.qwen/projects/proj/chats/c2.jsonl', s.lines(rows))
  const ev = run(qwen, s.ctx)
  assert.equal(ev.length, 6)
  const m = byKey(ev)
  assert.equal(m.size, 3)
  assert.deepEqual(nums(m.get('qwen:q1:u1')), [60, 40, 0, 30])
  assert.equal(m.get('qwen:q1:u1').ts, T)
  assert.equal(m.get('qwen:q1:u1').project, '/w')
  assert.equal(m.get('qwen:q1:u1').model, 'qwen3-coder')
  assert.deepEqual(nums(m.get('qwen:q1:u3')), [50, 0, 0, 25])
  assert.deepEqual(nums(m.get('qwen:q1:u4')), [10, 0, 0, 4])
  s.done()
})

test('copilot: session-store.db rows and session-state events, no double count', () => {
  const s = setup()
  const dbPath = join(s.home, '.copilot/session-store.db')
  mkdirSync(dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, cwd TEXT, created_at TEXT);
    CREATE TABLE assistant_usage_events (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, turn_index INTEGER, model TEXT, copilot_usage_model TEXT,
      input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER, reasoning_tokens INTEGER, total_nano_aiu INTEGER, duration_ms INTEGER, created_at TEXT);
    INSERT INTO sessions VALUES ('s1', '/w', '2026-01-02T03:00:00Z'), ('s2', '/p', '2026-01-02T03:00:00Z');
    INSERT INTO assistant_usage_events (session_id, turn_index, model, copilot_usage_model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, reasoning_tokens, total_nano_aiu, created_at)
      VALUES ('s1', 0, 'gpt-5', NULL, 1000, 50, 300, 100, 10, 2000000000, '2026-01-02T03:04:05Z'),
             ('s2', 0, 'gpt-5', NULL, 999, 99, 0, 0, 0, 0, '2026-01-02T03:04:05Z');`)
  db.close()
  const rec = { type: 'session.usage_record', id: 'e1', timestamp: '2026-01-02T03:04:05Z', data: { usage: { inputTokens: 500, outputTokens: 20, cacheReadTokens: 100, copilotUsage: { totalNanoAiu: 1e9 } } } }
  s.put('.copilot/session-state/s2/events.jsonl', s.lines([
    { type: 'session.start', data: { sessionId: 's2', context: { cwd: '/p' } } },
    { type: 'session.model_change', data: { newModel: 'claude-x' } },
    rec, rec,
  ]))
  const ev = run(copilot, s.ctx)
  const m = byKey(ev)
  const a = m.get('copilot:s1:1')
  assert.deepEqual(nums(a), [600, 300, 100, 50])
  assert.equal(a.model, 'gpt-5')
  assert.equal(a.ts, T)
  assert.equal(a.project, '/w')
  assert.ok(Math.abs(a.cost - 0.02) < 1e-9)
  const b = m.get('copilot:s2:e1')
  assert.deepEqual(nums(b), [400, 100, 0, 20])
  assert.equal(b.model, 'claude-x')
  assert.equal(b.project, '/p')
  assert.equal(ev.filter(e => e.key === 'copilot:s2:e1').length, 2)
  assert.equal(m.size, 2)
  s.done()
})

test('droid: one event per session with stable key, router model resolved', () => {
  const s = setup()
  const usage = { inputTokens: 100, outputTokens: 50, cacheCreationTokens: 7, cacheReadTokens: 300, thinkingTokens: 5 }
  s.put('.factory/sessions/proj/abc.settings.json', { model: 'custom:Claude-Opus-[Anthropic]-0', providerLock: 'anthropic', providerLockTimestamp: '2026-01-02T03:04:05Z', tokenUsage: usage })
  s.put('.factory/sessions/proj/def.settings.json', { model: 'auto', effectiveFactoryRouterModel: { modelId: 'glm-5' }, tokenUsage: { inputTokens: 1 } })
  s.put('.factory/sessions/proj/empty.settings.json', { model: 'x' })
  const ev = run(droid, s.ctx)
  const m = byKey(ev)
  assert.equal(m.size, 2)
  const a = m.get('droid:abc')
  assert.deepEqual(nums(a), [100, 300, 7, 55])
  assert.equal(a.model, 'custom:Claude-Opus-[Anthropic]-0')
  assert.equal(a.provider, 'anthropic')
  assert.ok(a.ts >= T)
  assert.equal(m.get('droid:def').model, 'glm-5')
  s.put('.factory/sessions/proj/abc.settings.json', { model: 'x', tokenUsage: { ...usage, inputTokens: 150 } })
  assert.equal(run(droid, s.ctx).find(e => e.key === 'droid:abc').inp, 150)
  s.done()
})

test('kimi: kimi-cli StatusUpdate and kimi-code usage.record', () => {
  const s = setup()
  s.put('.kimi/config.json', { model: 'kimi-k2' })
  const su = { timestamp: 1767323045.5, message: { type: 'StatusUpdate', payload: { message_id: 'm1', token_usage: { input_other: 10, output: 20, input_cache_read: 30, input_cache_creation: 4 } } } }
  s.put('.kimi/sessions/g1/u1/wire.jsonl', s.lines([{ type: 'metadata' }, su, su, { message: { type: 'StatusUpdate', payload: { message_id: 'm2', token_usage: {} } } }]))
  const rec = { type: 'usage.record', usageScope: 'turn', model: '__kimi_env_model__', time: 1767323045000, agentId: 'main', usage: { inputOther: 7, output: 8, inputCacheRead: 9, inputCacheCreation: 1 } }
  s.put('.kimi-code/sessions/ws/s1/agents/main/wire.jsonl', s.lines([
    { type: 'llm.request', model: 'kimi-code/kimi-k3', time: 1767323044000 },
    rec, rec,
    { ...rec, usageScope: 'session', time: 1 },
    { ...rec, agentId: 'other', time: 2 },
  ]))
  const ev = run(kimi, s.ctx)
  assert.equal(ev.length, 2)
  const cli = ev.find(e => e.session === 'u1')
  assert.deepEqual(nums(cli), [10, 30, 4, 20])
  assert.equal(cli.key, 'kimi:u1:m1')
  assert.equal(cli.model, 'kimi-k2')
  assert.equal(cli.ts, 1767323045.5)
  const code = ev.find(e => e.session === 's1')
  assert.deepEqual(nums(code), [7, 9, 1, 8])
  assert.equal(code.model, 'kimi-k3')
  assert.equal(code.ts, 1767323045)
  s.done()
})

test('openclaw: jsonl and sqlite (plain and zstd) share keys with copies', () => {
  const s = setup()
  const msg = (id, usage, extra = {}) => ({ type: 'message', id, message: { role: 'assistant', timestamp: 1767323045000, usage, ...extra } })
  const ev1 = msg('ev1', { input: 10, output: 20, cacheRead: 30, cacheWrite: 5, reasoningTokens: 8, cost: { total: 0.5 } })
  const rows = [
    { type: 'model_change', modelId: 'claude-x', provider: 'anthropic' },
    ev1,
    { type: 'message', id: 'u', message: { role: 'user' } },
    msg('art', { input: 0, output: 0 }, { api: 'openclaw-transcript', model: 'delivery-mirror' }),
  ]
  s.put('.openclaw/agents/a1/sessions/s1.jsonl', s.lines(rows))
  s.put('.openclaw/agents/a1/sessions/s2.jsonl', s.lines(rows))
  s.put('.openclaw/agents/a1/agent/codex-home/sessions/2026/rollout-x.jsonl', s.lines(rows))
  const dbPath = join(s.home, '.openclaw/agents/a1/agent/openclaw-agent.sqlite')
  mkdirSync(dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec(`CREATE TABLE session_windows (session_id TEXT PRIMARY KEY, model TEXT);
    CREATE TABLE transcript_events (session_id TEXT, seq INTEGER, event_json TEXT, event_zstd BLOB, event_utf8_bytes INTEGER, created_at INTEGER, PRIMARY KEY (session_id, seq));
    INSERT INTO session_windows VALUES ('s3', 'gpt-x'), ('s4', 'claude-x');`)
  const ins = db.prepare('INSERT INTO transcript_events VALUES (?, ?, ?, ?, ?, ?)')
  const json = e => JSON.stringify(e)
  const zst = json(msg('ev3', { input: 3, output: 4 }))
  ins.run('s3', 1, json(msg('ev2', { input: 1, output: 2 })), null, null, 1767323045000)
  ins.run('s3', 2, null, zstdCompressSync(zst), Buffer.byteLength(zst), 1767323045000)
  ins.run('s4', 1, json(ev1), null, null, 1767323045000)
  db.close()
  const all = run(openclaw, s.ctx)
  const m = byKey(all)
  assert.equal(all.length, 5)
  assert.equal(m.size, 3)
  const a = m.get('openclaw:ev1:1767323045000:10:20')
  assert.deepEqual(nums(a), [10, 30, 5, 20])
  assert.equal(a.model, 'claude-x')
  assert.equal(a.provider, 'anthropic')
  assert.equal(a.cost, 0.5)
  assert.equal(a.ts, 1767323045)
  assert.equal(all.filter(e => e.key === a.key).length, 3)
  const b = m.get('openclaw:ev2:1767323045000:1:2')
  assert.deepEqual(nums(b), [1, 0, 0, 2])
  assert.equal(b.model, 'gpt-x')
  assert.deepEqual(nums(m.get('openclaw:ev3:1767323045000:3:4')), [3, 0, 0, 4])
  s.done()
})

test('amp: local thread messages, ledger fallback', () => {
  const s = setup()
  const thread = { id: 'T-1', created: 1767323045000, messages: [
    { role: 'user', messageId: 0 },
    { role: 'assistant', messageId: 1, usage: { model: 'claude-x', inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 30, cacheCreationInputTokens: 4, credits: 1.5 } },
    { role: 'assistant', messageId: 2, usage: { model: 'claude-x', inputTokens: 1, outputTokens: 2, timestamp: '2026-01-02T03:04:05Z' } },
  ] }
  s.put('.local/share/amp/threads/T-1.json', thread)
  s.put('.local/share/amp/threads/T-copy.json', thread)
  s.put('.local/share/amp/threads/T-2.json', { id: 'T-2', created: 1767323045000, messages: [], usageLedger: { events: [{ model: 'gpt-x', toMessageId: 3, tokens: { input: 5, output: 6, cacheReadInputTokens: 7 } }] } })
  const ev = run(amp, s.ctx)
  const m = byKey(ev)
  assert.equal(ev.length, 5)
  assert.equal(m.size, 3)
  assert.deepEqual(nums(m.get('amp:T-1:1')), [10, 30, 4, 20])
  assert.equal(m.get('amp:T-1:1').ts, 1767323045)
  assert.equal(m.get('amp:T-1:2').ts, T)
  assert.deepEqual(nums(m.get('amp:T-2:L3')), [5, 7, 0, 6])
  assert.equal(m.get('amp:T-2:L3').model, 'gpt-x')
  s.done()
})

test('vibe: meta.json stats and unified journal', () => {
  const s = setup()
  s.put('.vibe/logs/session/session_20260102_aaa/meta.json', { session_id: 'v1', start_time: '2026-01-02T03:04:05', config: { active_model: 'devstral' }, environment: { working_directory: '/w' }, stats: { session_prompt_tokens: 100, session_completion_tokens: 20, session_cached_tokens: 40 } })
  s.put('.vibe/logs/session/session_20260102_bbb/meta.json', { session_id: 'v1', start_time: '2026-01-02T03:04:05', config: { active_model: 'devstral' }, environment: { working_directory: '/w' }, stats: { session_prompt_tokens: 100, session_completion_tokens: 20, session_cached_tokens: 40 } })
  s.put('.vibe/logs/session/unified/u1/meta.json', { session_id: 'u1', start_time: '2026-01-02T03:04:05Z' })
  const call = usage => ({ type: 'action_result', payload: { result: { type: 'completion_succeeded', result: { usage } } } })
  s.put('.vibe/logs/session/unified/u1/journal/0001.jsonl', s.lines([
    call({ input_tokens: 100, output_tokens: 10, cached_input_tokens: 30, cache_write_tokens: 10, reasoning_tokens: 3 }),
    { type: 'projection_delta', payload: {} },
    call({ input_tokens: 50, output_tokens: 5 }),
  ]))
  const ev = run(vibe, s.ctx)
  assert.equal(ev.length, 3)
  const a = ev.filter(e => e.key === 'vibe:v1')
  assert.equal(a.length, 2)
  assert.deepEqual(nums(a[0]), [60, 40, 0, 20])
  assert.deepEqual(a[0], { ...a[1] })
  assert.equal(a[0].model, 'devstral')
  assert.equal(a[0].ts, T)
  assert.equal(a[0].project, '/w')
  const u = ev.find(e => e.key === 'vibe:u1')
  assert.deepEqual(nums(u), [110, 30, 10, 15])
  assert.equal(u.model, 'mistral-medium-latest')
  s.done()
})

test('grok: turn_completed usage, retransmission counted once', () => {
  const s = setup()
  const turn = out => ({ method: 'session/update', params: { sessionId: 'sess1', _meta: { agentTimestampMs: 1767323045000 }, update: { sessionUpdate: 'turn_completed', promptId: 'p1', usage: { inputTokens: 100, outputTokens: out, cachedReadTokens: 60, reasoningTokens: 10, totalTokens: 100 + out } } } })
  s.put('.grok/sessions/%2Fwork%2Fproj/sess1/updates.jsonl', s.lines([
    { method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', _meta: { modelId: 'grok-code-fast-1' } } } },
    turn(20),
    turn(30),
    { method: 'session/update', params: { update: { sessionUpdate: 'turn_completed', usage: { inputTokens: 5, outputTokens: 6 } } } },
  ]))
  const ev = run(grok, s.ctx)
  assert.equal(ev.length, 2)
  const a = ev.find(e => e.key === 'grok:sess1:prompt:p1')
  assert.deepEqual(nums(a), [40, 60, 0, 30])
  assert.equal(a.model, 'grok-code-fast-1')
  assert.equal(a.ts, 1767323045)
  assert.equal(a.project, '/work/proj')
  assert.deepEqual(nums(ev.find(e => e.key === 'grok:sess1:usage:2')), [5, 0, 0, 6])
  s.done()
})
