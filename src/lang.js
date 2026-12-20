import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fmt } from '../web/i18n.js'
import { paths, readJson, writeJson } from './store.js'

const own = new URL('../web/lang/', import.meta.url)
const read = file => JSON.parse(readFileSync(new URL(file, own), 'utf8'))
const english = read('en.json')
const codes = dir => existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort() : []

// Anything a pack leaves out stays in English.
const merge = (base, mine) => Object.fromEntries(Object.entries(base).map(([k, v]) => {
  const m = mine?.[k]
  return [k, v && typeof v === 'object' ? (m && typeof m === 'object' ? ('other' in v ? { other: v.other, ...m } : merge(v, m)) : v) : typeof m === 'string' ? m : v]
}))

export function packs(dir = paths.lang) {
  const out = {}
  for (const c of codes(own)) out[c] = { ...merge(english, read(c + '.json')), code: c }
  for (const c of codes(dir)) out[c] = { ...merge(out[c] || english, readJson(join(dir, c + '.json'), {})), code: c }
  return out
}

// Writes a code the standard way: pt-br is pt-BR.
export function codeOf(code) {
  try { return code && Intl.getCanonicalLocales(code)[0] } catch { return code }
}

export function newPack(code, dir = paths.lang) {
  let locale
  try { locale = /^[a-z]{2,3}(-[a-z0-9]+)*$/i.test(code) && Intl.getCanonicalLocales(code)[0] } catch {}
  if (!locale) throw new Error(`"${code}" is not a language code. Examples: de, pt-BR, zh-Hans`)
  const file = join(dir, locale + '.json')
  if (existsSync(file) || codes(own).includes(locale)) throw new Error(`${locale} already exists${existsSync(file) ? ': ' + file : ''}`)
  const forms = formsOf(locale)
  const name = new Intl.DisplayNames([locale], { type: 'language' }).of(locale)
  mkdirSync(dir, { recursive: true })
  writeJson(file, { ...english, name, locale, dir: /^(ar|he|fa|ur|ps|yi|dv|ckb|sd|ug)\b/.test(locale) ? 'rtl' : 'ltr',
    nouns: Object.fromEntries(Object.entries(english.nouns).map(([k, v]) => [k, Object.fromEntries(forms.map(c => [c, v[c] || v.other]))])) })
  return file
}

const leaves = (o, at = '') => Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' ? leaves(v, at + k + '.') : [[at + k, v]])
const names = s => [...String(s).matchAll(/\{(\w+)/g)].map(m => m[1]).sort().join(' ')
const shows = new Set([...Object.keys(fmt(english)).filter(k => !['lang', 'n', 'fill'].includes(k)), ...Object.keys(english.nouns)])

const ORDER = ['zero', 'one', 'two', 'few', 'many', 'other']
const formsOf = code => { const has = new Intl.PluralRules(code).resolvedOptions().pluralCategories; return ORDER.filter(c => has.includes(c)) }

// Which numbers use which plural form: { one: [1, 21], few: [2, 3], ... }
export function pluralForms(code) {
  const rules = new Intl.PluralRules(code), out = {}
  for (const n of [...Array(201).keys(), 1.5]) (out[rules.select(n)] ||= []).push(n)
  return Object.fromEntries(formsOf(code).map(k => [k, (out[k] || []).slice(0, 5)]))
}

export function checkPack(asked, dir = paths.lang) {
  const code = codeOf(asked), file = join(dir, code + '.json'), pack = existsSync(file) ? readJson(file) : codes(own).includes(code) ? read(code + '.json') : null
  if (!pack) throw new Error(`there is no language "${code}". Start it with: agent-universe lang new ${code}`)
  const mine = new Map(leaves(pack)), errors = [], same = [], text = leaves({ ui: english.ui, notes: english.notes, channels: english.channels, save: english.save, finds: english.finds })
  for (const [k, v] of text) {
    const m = mine.get(k)
    if (typeof m !== 'string' || !m.trim()) errors.push(`${k}: missing`)
    else if (names(m) !== names(v)) errors.push(`${k}: placeholders differ. English has "${names(v)}", this has "${names(m)}"`)
    else if ([...m.matchAll(/\{\w+\|(\w+)\}/g)].some(x => !shows.has(x[1]))) errors.push(`${k}: unknown format. After the bar use one of: ${[...shows].join(', ')}`)
    else if (m === v && /[a-z]{3}/i.test(v.replace(/\{[^}]*\}|You're absolutely right/g, ''))) same.push(k)
  }
  const known = new Set(text.map(([k]) => k))
  for (const k of mine.keys()) if (!known.has(k) && !/^(name|locale|dir|nouns\.)/.test(k)) errors.push(`${k}: unknown key`)
  for (const [noun] of Object.entries(english.nouns)) for (const form of formsOf(pack.locale || code))
    if (!pack.nouns?.[noun]?.[form]) errors.push(`nouns.${noun}.${form}: missing plural form`)
  if (pack.locale !== 'en') for (const [noun, forms] of Object.entries(english.nouns)) if (pack.nouns?.[noun]?.other === forms.other) same.push('nouns.' + noun)
  return { errors, same, total: text.length }
}
