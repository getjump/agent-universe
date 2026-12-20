import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fmt } from '../web/i18n.js'
import { adapters } from './adapters/index.js'
import { choose, installed, request, self, start } from './ask.js'
import { build, collect, counted, newPage, query, supported, teach, worded } from './build.js'
import { makeCtx } from './ctx.js'
import { fillDemo } from './demo.js'
import { checkPack, codeOf, newPack, packs, pluralForms } from './lang.js'
import { listen } from './phrase.js'
import { scan } from './scan.js'
import { link, openInBrowser, serve } from './show.js'
import { HOME, openStore, paths, readJson, writeJson } from './store.js'

const HELP = `agent-universe - a 3D year in review of your coding agents, made from local logs

  agent-universe                 read the logs, build the page, open it in the browser,
                                 then offer to start a coding agent that looks for more
  agent-universe --demo          the same page with invented data

Commands
  scan                           read new logs into ${HOME}
  data                           totals and findings as JSON
  insights                       findings as text
  query "SELECT ..."             read-only SQL over the collected events, prints JSON
  schema                         tables and functions for query
  count "ты прав" "du hast recht"  how many answers say these words, in any language. Prints numbers, never the text
  add-insight '{"title": ...}'   put your own finding on the page
  page new <name> [title]        create an extra page in ${join(HOME, 'pages')}
  lang                           languages of the page
  lang new <code>                start a translation in ${paths.lang}
  lang check <code>              what is missing or broken in it
  lang use <code>                make it the language of the page
  build                          build the site without opening it
  open [page]                    build, open in the browser and print the link
  video                          a vertical video of the year, 27 seconds on the beat: watch it, save it as MP4
  serve                          give the site a http://127.0.0.1 link until Ctrl+C
  ask [task]                     start one of your coding agents on it: look for funny patterns,
                                 or your own task, for example: ask "translate the page into Polish"
  guide                          instructions for a coding agent that runs this tool for you
  agents                         supported agents and what was found here

Options
  --year 2026    --lang en    --out <folder>    --no-open    --no-scan
  --with claude (the agent for ask)    --port 4747    --host 127.0.0.1    --demo    --help`

const SCHEMA = `events   one row per model response
  key, agent, provider, model, ts (UTC seconds)
  inp, cr, cw, out      fresh input, cache read, cache write, output tokens
  session, project      session id and working folder
  sub                   1 = made by a subagent
  cost                  USD if the agent logged it, else NULL
  est                   1 = estimated day total, not a real response
  whole                 1 = total of a whole session, not one response
  aux                   1 = short service call made by the agent itself
  "right"               1 = the text says "you're absolutely right" in one of the known languages, NULL = no text or not checked.
                        For other words use: agent-universe count "..."
  via                   the company that ran the model behind OpenRouter, NULL = not logged
tools    one row per tool call: id, agent, model, ts, session, name

Functions
  local(ts)                                'YYYY-MM-DD HH:MM' in local time, follows you across time zones when Codex logs exist
  model(name)                              short readable model name
  price(model, inp, cr, cw, out, cost)     logged cost, or the cost at API prices

For counts of responses add: WHERE NOT est AND NOT whole AND NOT aux`

const say = s => process.stderr.write(s + '\n')

async function runScan(db, config, more = {}) {
  const tty = process.stderr.isTTY, started = Date.now()
  let last = 0
  const r = await scan(db, { roots: config.roots, ...more, onProgress(p) {
    if (p.error) return say(p.error)
    if (tty && (Date.now() - last > 120 || p.files === p.of)) { last = Date.now(); process.stderr.write(`\r\x1b[KReading logs: ${p.files} of ${p.of} files, ${Math.floor(p.share * 100)}%`) }
  } })
  if (tty && r.files) process.stderr.write('\r\x1b[K')
  say(r.files ? `Read ${r.files} new or changed files in ${((Date.now() - started) / 1000).toFixed(1)} s.` : 'No new logs.')
  if (r.errors.length) say(`${r.errors.length} files could not be read. The first one: ${r.errors[0]}`)
}

function nothing(years, year) {
  say(year && years.length ? `No token counts for ${year}. Years with logs: ${years.join(', ')}.` : 'No coding agent logs with token counts were found here.')
  say('See the supported agents with: agent-universe agents. Look at the page with invented data: agent-universe --demo')
  process.exitCode = 1
}

export async function main(argv) {
  let args
  try {
    args = parseArgs({ args: argv, allowPositionals: true, options: { year: { type: 'string' }, lang: { type: 'string' }, out: { type: 'string' }, port: { type: 'string' }, host: { type: 'string' }, with: { type: 'string' },
      demo: { type: 'boolean' }, json: { type: 'boolean' }, 'no-open': { type: 'boolean' }, 'no-scan': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } })
  } catch (e) { say(e.message); say(HELP); process.exitCode = 2; return }
  const { values: o, positionals } = args, [cmd = 'open', ...rest] = positionals
  if (o.help || cmd === 'help') return console.log(HELP)
  if (cmd === 'schema') return console.log(SCHEMA)
  if (cmd === 'guide') return console.log(readFileSync(new URL('../skills/agent-universe/SKILL.md', import.meta.url), 'utf8').replace(/^---[\s\S]*?---\s*/, '').replace(/`agent-universe` below means.*/, () => `\`agent-universe\` below means \`${self}\`. Always write it out in full.`))
  const year = o.year && +o.year
  if (o.year && !(year > 2000 && year < 2100)) { say('--year must look like 2026'); process.exitCode = 2; return }

  try {
    if (cmd === 'add-insight') {
      const x = JSON.parse(rest[0] || '')
      for (const k of ['title', 'big', 'text']) if (!x[k]) throw new Error(`the finding needs "${k}"`)
      const list = readJson(paths.insights, []).filter(i => !x.id || i.id !== x.id)
      writeJson(paths.insights, [...list, x])
      return console.log(paths.insights)
    }
    if (cmd === 'lang') {
      const [what, code] = rest
      if (what === 'new' && code) {
        console.log(newPack(code))
        return say(`Plural forms in "nouns", with numbers that use them:\n${Object.entries(pluralForms(code)).map(([k, v]) => `  ${k.padEnd(6)} ${v.join(', ')}`).join('\n')}`)
      }
      if (what === 'check' && code) {
        const { errors, same, total } = checkPack(code)
        errors.forEach(e => console.log(e))
        if (same.length) console.log(`Still in English (${same.length} of ${total}): ${same.join(', ')}`)
        if (!errors.length && !same.length) console.log(`${code}: all ${total} texts are translated`)
        if (errors.length) process.exitCode = 1
        return
      }
      if (what === 'use' && code) {
        if (!packs()[codeOf(code)]) throw new Error(`there is no language "${code}". Start it with: agent-universe lang new ${code}`)
        writeJson(paths.config, { ...readJson(paths.config, {}), lang: codeOf(code) })
        return console.log(paths.config)
      }
      if (what) throw new Error('use: agent-universe lang, or lang with new, check or use and a language code')
      return Object.values(packs()).forEach(p => console.log(`${p.code.padEnd(8)} ${p.name}`))
    }
    let config = readJson(paths.config, {})
    const langs = packs(), lang = codeOf(o.lang || config.lang)
    if (lang && !langs[lang]) throw new Error(`there is no language "${lang}". Available: ${Object.keys(langs).join(', ')}. Add one with: agent-universe lang new ${lang}`)
    if (cmd === 'count') {
      if (!rest.length) throw new Error('use: agent-universe count "first phrase" "second phrase"')
      if (o.demo) throw new Error('the demo has no texts to count in')
      listen(rest)
      const memory = openStore(':memory:')
      await runScan(memory, config, { phrases: rest, only: adapters.filter(a => a.says).map(a => a.id) })
      return console.log(JSON.stringify(counted(memory, rest, year || config.year), null, 1))
    }
    const db = openStore(o.demo ? ':memory:' : paths.db)
    if (o.demo) config = { ...fillDemo(db, year || 2026), lang: config.lang }
    const options = { year: year || config.year, lang, config, ...(o.demo ? { pages: '', own: '' } : {}) }
    const f = fmt(langs.en)
    const used = () => new Map(db.prepare('SELECT agent, sum(inp+cr+cw+"out") t FROM events GROUP BY 1').all().map(r => [r.agent, r.t]))
    const mine = () => ({ findings: readJson(paths.insights, []).length, pages: existsSync(paths.pages) ? readdirSync(paths.pages).filter(p => p.endsWith('.html')).length : 0 })

    // Hands the terminal to a coding agent, then builds the page again with what it made.
    async function ask(task, title) {
      const list = installed(used()), tty = process.stdin.isTTY && process.stderr.isTTY
      let helper = null
      if (o.with) {
        const name = o.with.toLowerCase()
        helper = list.find(h => [h.id, h.bin, h.name.toLowerCase()].includes(name))
        if (!helper) throw new Error(`"${o.with}" was not found here. Installed: ${list.map(h => h.bin).join(', ') || 'none of the agents this tool can start'}`)
      } else if (tty) helper = await choose(list, title)
      else throw new Error(`choose an agent with --with: ${list.map(h => h.bin).join(', ') || 'none of the agents this tool can start was found'}`)
      if (!helper) return
      const text = request(task, lang && lang !== 'en' && new Intl.DisplayNames(['en'], { type: 'language' }).of(lang))
      if (helper === 'text') return console.log(`\n${text}`)
      const before = mine()
      db.close()
      say(`Starting ${helper.name} in ${HOME}. It works with your own account and may first ask whether you trust this folder. Leave it when it is done.`)
      mkdirSync(HOME, { recursive: true })
      await start(helper, text, HOME)
      const after = mine(), again = openStore(paths.db), r = build(again, { ...options, config: readJson(paths.config, {}), lang: codeOf(o.lang || readJson(paths.config, {}).lang), out: paths.site })
      again.close()
      r.errors?.forEach(e => say(`Query failed in ${e}`))
      say(`${after.findings} findings of your own (${after.findings - before.findings} new), ${after.pages} extra pages (${after.pages - before.pages} new).`)
      if (r.file) console.log(link(r.file))
    }
    if (cmd === 'ask') {
      if (o.demo) throw new Error('the demo has invented data, so there is nothing to look for')
      if (!o['no-scan']) await runScan(db, config)
      return await ask(rest.join(' '), rest.length ? 'Which agent should do it?' : 'Which agent should look for funny patterns and make pages?')
    }

    if (cmd === 'agents') {
      const ctx = makeCtx({ roots: config.roots }), have = used()
      for (const a of supported()) {
        let files = 0
        try { files = a.find(ctx).length } catch {}
        console.log(`${a.name.padEnd(26)} ${files ? `${f.num(files)} files` : '-'}${have.get(a.id) ? `, ${f.tok(have.get(a.id))} tokens` : ''}`)
      }
      return
    }
    if (cmd === 'page') {
      if (rest[0] !== 'new' || !rest[1]) throw new Error('use: agent-universe page new <name> [title]')
      return console.log(newPage(rest[1], rest.slice(2).join(' '), year || config.year || new Date().getFullYear(), lang))
    }
    if (!['scan', 'data', 'insights', 'query', 'build', 'open', 'video', 'serve'].includes(cmd)) throw new Error(`unknown command "${cmd}". See agent-universe --help`)
    if (!o.demo && !o['no-scan'] && cmd !== 'query') await runScan(db, config)
    if (cmd === 'scan') return
    if (cmd === 'query') {
      return console.log(JSON.stringify(query(teach(db), rest.join(' ')), null, 1))
    }
    if (cmd === 'data' || cmd === 'insights') {
      const { data, years } = collect(db, options)
      if (!data) return nothing(years, year)
      const words = worded(data.insights, langs[lang] || langs.en)
      if (cmd === 'data') return console.log(JSON.stringify({ ...data, insights: words }, null, 1))
      for (const i of words) console.log(`${i.big} | ${i.title}\n  ${i.text}\n`)
      return
    }

    const out = o.out ? resolve(o.out) : o.demo ? join(HOME, 'demo') : paths.site
    const r = build(db, { ...options, out })
    if (!r.data) return nothing(r.years, year)
    r.errors.forEach(e => say(`Query failed in ${e}`))
    if (r.errors.length) process.exitCode = 1
    say(`${f.tok(r.data.total)} tokens, ${f.n(r.data.agents.length, 'agent')}, ${r.data.insights.length} findings for ${r.data.year}.`)
    let page = r.file
    if (cmd === 'video') page = join(out, 'video.html')
    if (cmd === 'open' && rest[0]) {
      page = join(out, 'pages', rest[0].replace(/\.html$/, '') + '.html')
      if (!existsSync(page)) throw new Error(`there is no page "${rest[0]}" in ${paths.pages}`)
    }
    if (cmd === 'serve') {
      const { url } = await serve(out, { port: o.port ? +o.port : undefined, host: o.host })
      console.log(url)
      if (!o['no-open']) await openInBrowser(url)
      say('Press Ctrl+C to stop.')
      return
    }
    console.log(link(page))
    if (cmd !== 'build' && !o['no-open'] && !await openInBrowser(link(page))) say('No browser here. Copy the link, or run: agent-universe serve')
    // Only a person who started the bare command is asked. Agents run commands by name.
    if (!positionals.length && !o.demo && !o['no-open'] && config.ask !== false && process.stdin.isTTY && process.stderr.isTTY && !process.env.CI && !process.env.CLAUDECODE)
      await ask('', 'Let a coding agent look for funnier patterns and make pages of them? It uses your own account.')
  } catch (e) {
    say(e.message)
    process.exitCode = 1
  }
}
