const POSTER = 680

// Paints elements of the page on a canvas. They are laid out again in a column of the poster's width, so a phone and a wide
// screen give the same picture. Covers text, boxes, borders, bars, linear gradients, images, canvases and inline SVG.
async function drawPoster(spec) {
  await document.fonts.ready
  const host = document.createElement('div'), art = spec.shot ? 330 : 0
  host.className = 'poster'
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${POSTER}px`
  host.innerHTML = `<p class="kicker">${esc(spec.kicker)}</p><div style="height:${art ? art - 74 : 22}px"></div>${spec.head ? `<h1 class="big">${esc(spec.big)}</h1><p class="sub">${esc(spec.sub)}</p>` : ''}`
  for (const source of [].concat(spec.page)) {
    const part = source.cloneNode(true)
    part.querySelectorAll('button:not(.heat button),nav,select,dialog,script,style,[data-skip],[hidden]').forEach(e => e.remove())
    spec.trim?.(part, source)
    host.append(part)
  }
  host.insertAdjacentHTML('beforeend', '<p class="foot">github.com/getjump/agent-universe</p>')
  document.body.append(host)
  try {
    const box = host.getBoundingClientRect(), W = POSTER, H = Math.ceil(box.height), scale = Math.min(2.2, 16000 / H, Math.sqrt(16e6 / (W * H)))
    const c = document.createElement('canvas'), x = c.getContext('2d')
    c.width = Math.round(W * scale); c.height = Math.round(H * scale)
    x.scale(scale, scale)
    const g = x.createRadialGradient(W / 2, 170, 30, W / 2, 170, W * 1.1)
    g.addColorStop(0, '#14434b'); g.addColorStop(1, '#071a1f')
    x.fillStyle = g; x.fillRect(0, 0, W, H)
    let seed = 7
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
    x.fillStyle = '#f6f0e3'
    for (let i = 0; i < H / 9; i++) { x.globalAlpha = .08 + random() * .3; x.beginPath(); x.arc(random() * W, random() * H, .4 + random() * .7, 0, 7); x.fill() }
    x.globalAlpha = 1
    const shot = spec.shot?.(Math.round(W * 2), art * 2)
    if (shot) { fadeOut(shot, 0, shot.height, 0, shot.height * .66); x.drawImage(shot, 0, 0, W, art) }
    await paint(x, host, box)
    return c
  } finally { host.remove() }
}

// Makes a canvas transparent from the first point to the second.
function fadeOut(canvas, x0, y0, x1, y1) {
  const s = canvas.getContext('2d'), g = s.createLinearGradient(x0, y0, x1, y1)
  g.addColorStop(0, 'transparent'); g.addColorStop(1, '#000')
  s.globalCompositeOperation = 'destination-in'
  s.fillStyle = g; s.fillRect(0, 0, canvas.width, canvas.height)
}

async function paint(x, el, box) {
  const cs = getComputedStyle(el), r = el.getBoundingClientRect(), left = r.left - box.left, top = r.top - box.top, tag = el.tagName.toLowerCase()
  if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return
  x.save()
  x.globalAlpha *= +cs.opacity
  const size = Math.min(r.width, r.height) / 2, radius = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(k => { const v = cs[`border${k}Radius`]; return Math.min(size, v.endsWith('%') ? parseFloat(v) / 100 * r.width : parseFloat(v)) })
  const shape = () => { x.beginPath(); x.roundRect(left, top, r.width, r.height, radius) }
  const seen = color => !/^(transparent|rgba\(.*, 0\))$/.test(color)
  if (seen(cs.backgroundColor)) { x.fillStyle = cs.backgroundColor; shape(); x.fill() }
  const gradient = /^linear-gradient\((.*)\)$/.exec(cs.backgroundImage)
  if (gradient) { x.fillStyle = linear(x, gradient[1], left, top, r.width, r.height); shape(); x.fill() }
  const sides = ['Top', 'Right', 'Bottom', 'Left'].map(k => cs[`border${k}Style`] === 'none' ? 0 : parseFloat(cs[`border${k}Width`]))
  if (sides[0] && sides.every(w => w === sides[0])) {
    x.strokeStyle = cs.borderTopColor; x.lineWidth = sides[0]; x.beginPath()
    x.roundRect(left + sides[0] / 2, top + sides[0] / 2, r.width - sides[0], r.height - sides[0], radius); x.stroke()
  } else sides.forEach((w, i) => {
    if (!w) return
    x.fillStyle = cs[`border${['Top', 'Right', 'Bottom', 'Left'][i]}Color`]
    x.fillRect(i === 1 ? left + r.width - w : left, i === 2 ? top + r.height - w : top, i % 2 ? w : r.width, i % 2 ? r.height : w)
  })
  if (cs.overflowY !== 'visible') { shape(); x.clip() }
  if (tag === 'canvas' || tag === 'img') { if (r.width && r.height) try { x.drawImage(el, left, top, r.width, r.height) } catch {} }
  else if (tag === 'svg') { const i = await picture(el, r); if (i) x.drawImage(i, left, top, r.width, r.height) }
  else {
    if (cs.display === 'list-item' && cs.listStyleType !== 'none') {
      x.fillStyle = getComputedStyle(el, '::marker').color || cs.color
      x.beginPath(); x.arc(cs.direction === 'rtl' ? left + r.width + 12 : left - 12, top + (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5) / 2, 2.6, 0, 7); x.fill()
    }
    for (const n of el.childNodes) n.nodeType === 3 ? words(x, n, cs, box) : n.nodeType === 1 && await paint(x, n, box)
  }
  x.restore()
}

// Each word goes where the browser put it, so line breaks and alignment stay the same.
function words(x, node, cs, box) {
  const range = document.createRange(), link = node.parentElement.closest('a')
  x.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  x.fillStyle = cs.color; x.textAlign = 'left'; x.textBaseline = 'alphabetic'
  if ('letterSpacing' in x) x.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing
  const rects = (a, b) => { range.setStart(node, a); range.setEnd(node, b); return [...range.getClientRects()].filter(r => r.width) }
  const draw = (text, r, direction = cs.direction) => {
    x.direction = direction
    const m = x.measureText(text), a = m.fontBoundingBoxAscent, d = m.fontBoundingBoxDescent, y = r.top - box.top + (r.height - a - d) / 2 + a
    x.fillText(cs.textTransform === 'uppercase' ? text.toUpperCase() : cs.textTransform === 'lowercase' ? text.toLowerCase() : text, r.left - box.left, y)
    if (/underline/.test(cs.textDecorationLine) || link && /underline/.test(getComputedStyle(link).textDecorationLine)) x.fillRect(r.left - box.left, y + 2.5, r.width, 1)
  }
  const mixed = cs.direction === 'rtl' || /[\u0590-\u08ff\ufb1d-\ufefc]/.test(node.data)
  for (const m of node.data.matchAll(/\S+/g)) {
    const all = rects(m.index, m.index + m[0].length)
    if (!mixed && all.length < 2) { if (all[0]) draw(m[0], all[0]); continue }
    // A word broken between lines, or Latin inside right-to-left text: draw each piece whose letters stand side by side.
    let run = null
    const flush = () => run && draw(run.text, new DOMRect(run.left, run.top, run.right - run.left, run.height), run.dir)
    for (const g of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(m[0])) {
      const r = rects(m.index + g.index, m.index + g.index + g.segment.length)[0]
      if (!r) { if (run) run.text += g.segment; continue }
      const dir = run && Math.abs(r.top - run.top) < r.height / 2 && (Math.abs(r.left - run.right) < 1 ? 'ltr' : Math.abs(r.right - run.left) < 1 ? 'rtl' : null)
      if (dir && (!run.dir || run.dir === dir)) { run.dir = dir; run.text += g.segment; run.left = Math.min(run.left, r.left); run.right = Math.max(run.right, r.right) }
      else { flush(); run = { text: g.segment, left: r.left, right: r.right, top: r.top, height: r.height } }
    }
    flush()
  }
}

function linear(x, css, left, top, w, h) {
  const parts = css.split(/,(?![^(]*\))/).map(s => s.trim()), angle = /^(-?[\d.]+)deg$/.exec(parts[0]), to = /^to (\w+)/.exec(parts[0])
  if (angle || to) parts.shift()
  const a = (angle ? +angle[1] : to ? { top: 0, right: 90, bottom: 180, left: 270 }[to[1]] : 180) * Math.PI / 180, l = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))
  const cx = left + w / 2, cy = top + h / 2, dx = Math.sin(a) * l / 2, dy = -Math.cos(a) * l / 2, g = x.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy)
  parts.forEach((p, i) => { const at = / ([\d.]+)%$/.exec(p); try { g.addColorStop(Math.min(1, at ? at[1] / 100 : i / Math.max(1, parts.length - 1)), p.replace(/ [\d.]+(%|px)/g, '')) } catch {} })
  return g
}

// An SVG loses the page's styles when it becomes an image, so the computed ones are written into it.
async function picture(svg, r) {
  const copy = svg.cloneNode(true), from = [svg, ...svg.querySelectorAll('*')], to = [copy, ...copy.querySelectorAll('*')]
  from.forEach((e, i) => { const cs = getComputedStyle(e); for (const k of ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'opacity', 'fill-opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'display']) to[i].style.setProperty(k, cs.getPropertyValue(k)) })
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); copy.setAttribute('width', r.width * 2); copy.setAttribute('height', r.height * 2)
  if (!copy.getAttribute('viewBox')) copy.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`)
  const i = new Image()
  i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy))
  return i.decode().then(() => i, () => null)
}
