// Formats numbers, dates and templates for one language pack. `pack` is the pack itself or, inside a page, its code.
// A template value looks like {name}, {name|tok} or {name|session}: a formatter from this file or a noun from the pack.
function fmt(pack) {
  const p = typeof pack === 'string' ? LANGS[pack] || LANGS.en : pack, L = p.locale
  const num = (x, d = 0) => new Intl.NumberFormat(L, { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' }).format(x)
  const date = (s, o) => new Intl.DateTimeFormat(L, { timeZone: 'UTC', ...o }).format(typeof s === 'string' ? Date.parse(s) : s)
  const plural = new Intl.PluralRules(L)
  const f = {
    lang: p.code, num,
    dec: x => num(x, 1),
    tok(t) {
      const digits = t >= 999.5e6 ? 1 : t >= 999.5e3 && t < 9.95e6 ? 1 : 0
      return new Intl.NumberFormat(L, { notation: t >= 1e3 ? 'compact' : 'standard', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(t)
    },
    usd: x => '$' + num(x, x < 10 && x % 1 ? 2 : 0),
    pct: x => num(x * 100, x > 0 && x < .1 && x * 100 % 1 > .05 ? 1 : 0) + '%',
    times: x => p.ui.times.replace('{n}', num(x, x < 10 && x % 1 ? 1 : 0)),
    n(x, noun) { const forms = p.nouns[noun], whole = Number.isInteger(x); return `${num(x, whole ? 0 : 1)} ${forms ? forms[plural.select(whole ? x : Math.round(x * 10) / 10)] ?? forms.other : noun}` },
    date: s => date(s, { day: 'numeric', month: 'long' }),
    fullDate: s => date(s, { day: 'numeric', month: 'long', year: 'numeric' }),
    month: m => date(Date.UTC(2026, m, 1), { month: 'long' }),
    monthShort: m => date(Date.UTC(2026, m, 1), { month: 'short' }).replace('.', ''),
    weekday: d => date(Date.UTC(2026, 1, 1 + d), { weekday: 'long' }),
    weekdayShort: d => date(Date.UTC(2026, 1, 1 + d), { weekday: 'short' }).replace('.', ''),
    clock: h => String(Math.floor(h)).padStart(2, '0') + ':' + String(Math.floor(h % 1 * 60)).padStart(2, '0'),
    fill: (text, values = {}, item) => text.replace(/\{(\w+)(?:\|(\w+))?\}/g, (_, k, how) => {
      const v = values[k]
      if (Array.isArray(v)) return v.map(x => typeof x === 'string' ? x : f.fill(item, x)).join(', ')
      return !how ? v : typeof f[how] === 'function' && how !== 'n' && how !== 'fill' ? f[how](v) : f.n(v, how)
    }),
  }
  return f
}
// Text of one finding. Findings added by hand hold a string, or one string per language.
function finding(x, pack) {
  const p = typeof pack === 'string' ? LANGS[pack] || LANGS.en : pack
  if (!x.own) {
    const d = p.finds[x.id], f = fmt(p), go = s => f.fill(s, x.vars, d.item)
    return { title: go(d.title), big: go(d.big), text: go(d.text) + (x.more ? ' ' + go(d.more) : '') }
  }
  return { title: local(x.title, p.code), big: local(x.big, p.code), text: local(x.text, p.code) }
}
const local = (v, lang) => v && typeof v === 'object' ? v[lang] ?? v.en ?? Object.values(v)[0] : String(v ?? '')
export { fmt, finding, local }
