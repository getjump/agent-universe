// Small chart helpers shared by the main page and by pages that agents write. Each returns an HTML string.
const $ = id => document.getElementById(id)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const row = (name, value, share, color = 'var(--sea)', note = '') =>
  `<div class="row"><b>${esc(name)}</b><i>${esc(value)}</i><div class="bar"><u style="width:${Math.max(Math.min(share, 1) * 100, .2)}%;--c:${color}"></u></div>${note ? `<small>${note}</small>` : ''}</div>`
const bars = (rows, show = String, color) => { const max = Math.max(...rows.map(r => r[1]), 1e-9); return rows.map(([n, v]) => row(n, show(v), v / max, color)).join('') }
const columns = (values, title = (v, i) => v) => {
  const max = Math.max(...values, 1e-9), top = values.indexOf(max)
  return `<div class="cols">${values.map((v, i) => `<i${i === top ? ' class="top"' : ''} title="${esc(title(v, i))}" style="height:${v / max * 100}%"></i>`).join('')}</div>`
}
const HEAT = ['#15373e', '#1f5a60', '#2f8a86', '#63c7b8', '#ffc3a8', '#ff8466']
// Colour steps follow the spread of the person's own days, so light and heavy users both get a readable map.
function heatScale(values) {
  const v = values.filter(x => x > 0).sort((a, b) => a - b), cut = [.35, .6, .8, .93].map(q => v[Math.floor(q * v.length)] ?? 0)
  return x => HEAT[x > 0 ? 1 + cut.filter(c => x >= c && c > v[0]).length : 0]
}
const heat = (rows, title = (v, r, c) => v) => {
  const color = heatScale(rows.flatMap(r => r[1]))
  return `<div class="heat" style="--n:${rows[0][1].length}">${rows.map(([label, values], r) => `<div><span>${esc(label)}</span>${values.map((v, c) => `<i title="${esc(title(v, r, c))}" style="background:${color(v)}"></i>`).join('')}</div>`).join('')}</div>`
}
