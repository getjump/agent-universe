import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'

// Agents that can be started in the terminal with the first request already sent. No flag here skips the agent's own permission questions.
// Crush, Kimi, Amp, Grok Build, Codebuff and OpenClaw have no such start, for them there is the text to paste.
// `shy` marks a command name that other programs use too: it is offered only when logs of the agent were found.
const first = p => [p]
export const helpers = [
  { id: 'claude-code', name: 'Claude Code', bin: 'claude', args: first },
  { id: 'codex', name: 'Codex', bin: 'codex', args: first },
  { id: 'opencode', name: 'OpenCode', bin: 'opencode', args: p => ['--prompt', p] },
  { id: 'omp', name: 'omp', bin: 'omp', args: first },
  { id: 'pi', name: 'Pi', bin: 'pi', args: first },
  { id: 'antigravity', name: 'Antigravity CLI', bin: 'agy', args: p => ['-i', p] },
  { id: 'hermes', name: 'Hermes', bin: 'hermes', args: p => ['chat', '-q', p] },
  { id: 'commandcode', name: 'Command Code', bin: 'command-code', args: first },
  { id: 'gemini', name: 'Gemini CLI', bin: 'gemini', args: p => ['-i', p] },
  { id: 'qwen', name: 'Qwen Code', bin: 'qwen', args: p => ['-i', p] },
  { id: 'copilot', name: 'GitHub Copilot CLI', bin: 'copilot', args: p => ['-i', p] },
  { id: 'cursor', name: 'Cursor CLI', bin: 'cursor-agent', args: first },
  { id: 'droid', name: 'Factory Droid', bin: 'droid', args: first },
  { id: 'kilo', name: 'Kilo CLI', bin: 'kilo', args: p => ['--prompt', p] },
  { id: 'cline', name: 'Cline CLI', bin: 'cline', args: p => ['-i', p] },
  { id: 'augment', name: 'Augment Code', bin: 'auggie', args: first },
  { id: 'junie', name: 'Junie', bin: 'junie', args: p => ['--prompt', p] },
  { id: 'vibe', name: 'Mistral Vibe', bin: 'vibe', args: first },
  { id: 'goose', name: 'Goose', bin: 'goose', args: p => ['run', '-s', '-t', p], shy: 1 },
]

export const self = [process.execPath, fileURLToPath(new URL('../bin/agent-universe.js', import.meta.url))].map(s => /\s/.test(s) ? `"${s}"` : s).join(' ')

function which(bin, env) {
  const windows = process.platform === 'win32', ends = windows ? (env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : ['']
  for (const dir of (env.PATH || env.Path || '').split(delimiter)) for (const end of ends) {
    const file = join(dir || '.', bin + end)
    try { if (statSync(file).isFile()) { accessSync(file, constants.X_OK); return file } } catch {}
  }
}

// Installed agents, the most used ones first. `used` is a map from agent id to tokens.
export const installed = (used = new Map(), env = process.env) => helpers.map(h => ({ ...h, path: which(h.bin, env), used: used.get(h.id) || 0 }))
  .filter(h => h.path && (!h.shy || used.has(h.id))).sort((a, b) => b.used - a.used)

export function request(task, language) {
  const what = task ? task.trim().replace(/[.!?]?$/, '.') : 'Look for funny patterns in my coding agent logs, make pages for the best ones and open the result in my browser.'
  return `${what} Use the agent-universe tool for it: first run this command and follow the guide it prints: ${self} guide${language ? `. Talk to me in ${language}` : ''}`
}

// Asks in the terminal. Returns an agent, 'text' for the request itself, or null.
export async function choose(list, title) {
  const io = createInterface({ input: process.stdin, output: process.stderr })
  try {
    process.stderr.write(`\n${title}\n${list.map((h, i) => `  ${i + 1}  ${h.name}`).join('\n')}${list.length ? '\n' : ''}  t  another one, print the text to paste\n`)
    for (;;) {
      const a = (await io.question('Number, t, or Enter to skip: ')).trim().toLowerCase()
      if (!a || a === 'n' || a === 'q') return null
      if (a === 't') return 'text'
      if (list[a - 1]) return list[a - 1]
    }
  } catch { return null } finally { io.close() }
}

// Runs the agent in this terminal and waits until the user leaves it.
export function start(helper, prompt, cwd) {
  const ignore = () => {}, options = { cwd, stdio: 'inherit' }
  process.on('SIGINT', ignore)
  return new Promise((done, fail) => {
    // On Windows most agents are .cmd files. They only start through a shell, so the text must not contain what a shell would read.
    const child = /\.(cmd|bat)$/i.test(helper.path) ? spawn([helper.path, ...helper.args(prompt.replace(/"/g, "'").replace(/%/g, ' percent').replace(/\s+/g, ' '))].map(a => `"${a}"`).join(' '), { ...options, shell: true }) : spawn(helper.path, helper.args(prompt), options)
    child.on('error', fail)
    child.on('close', code => done(code))
  }).finally(() => process.off('SIGINT', ignore))
}
