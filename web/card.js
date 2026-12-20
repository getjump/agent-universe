const SIZES = { post: [1080, 1350], story: [1080, 1920], wide: [1600, 900] }
const INK = { text: '#f6f0e3', soft: '#a9bfbd', coral: '#ff8466', sea: '#63c7b8', track: '#15373e' }

// spec: { kicker, big, sub, text, rows: [{ name, value, share, color }], lines: [], shot: (w, h, drop) => canvas | null,
//   page: an element or a list of them for the poster. Without `big` the poster is the only size. }
async function drawCard(spec, size, rtl) {
  await document.fonts.ready
  const [W, H] = SIZES[size], wide = size === 'wide', c = document.createElement('canvas'), x = c.getContext('2d'), pad = wide ? 84 : 76
  c.width = W; c.height = H
  const cx = wide ? W * .72 : W / 2, cy = H * (wide ? .5 : .3), g = x.createRadialGradient(cx, cy, 60, cx, cy, W * .85)
  g.addColorStop(0, '#14434b'); g.addColorStop(1, '#071a1f')
  x.fillStyle = g; x.fillRect(0, 0, W, H)

  const width = (wide ? W * .46 : W) - pad * (wide ? 1 : 2), font = (w, s, f = '"Golos Text"') => `${w} ${s}px ${f},sans-serif`
  const put = (s, px, py, f, color = INK.text, align = 'left') => {
    if (rtl) { px = 2 * pad + width - px; align = align === 'left' ? 'right' : 'left'; x.direction = 'rtl' }
    x.font = f; x.fillStyle = color; x.textAlign = align; x.fillText(s, px, py) }
  const wrap = (s, f) => {
    x.font = f
    const out = ['']
    // A language without spaces is broken between words, with punctuation kept on the word before it.
    const pieces = s.split(' ').flatMap(w => {
      if (x.measureText(w).width <= width) return [[' ', w]]
      const parts = []
      for (const p of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(w)) p.isWordLike || !parts.length ? parts.push([parts.length ? '' : ' ', p.segment]) : parts.at(-1)[1] += p.segment
      return parts
    })
    for (const [glue, w] of pieces) {
      const next = out.at(-1) ? out.at(-1) + glue + w : w
      if (x.measureText(next).width > width && out.at(-1)) out.push(w)
      else out[out.length - 1] = next
    }
    return out
  }
  // A number stays on one line. A longer title shrinks to 72 and then goes on up to three lines.
  let bigSize = (size === 'story' ? 128 : 108) + 4, big
  do { bigSize -= 4; big = wrap(spec.big, font(700, bigSize, 'Unbounded')) } while (bigSize > 40 && (big.length > (bigSize > 72 ? 1 : 3) || big.some(l => x.measureText(l).width > width)))

  const blocks = []
  const block = (h, draw) => blocks.push({ h, draw })
  big.forEach((l, i) => block(bigSize * (i < big.length - 1 ? 1.12 : 1), y => put(l, pad - 4, y + bigSize * .8, font(700, bigSize, 'Unbounded'))))
  if (spec.sub) wrap(spec.sub, font(600, 40)).forEach(l => block(52, y => put(l, pad, y + 42, font(600, 40))))
  if (spec.text) { block(spec.sub ? 10 : 22, () => {}); wrap(spec.text, font(400, 36)).forEach(l => block(50, y => put(l, pad, y + 38, font(400, 36), INK.soft))) }
  if (spec.rows?.length) {
    block(28, () => {})
    for (const r of spec.rows) block(82, y => {
      put(r.name, pad, y + 34, font(600, 34)); put(r.value, pad + width, y + 34, font(600, 34), INK.text, 'right')
      x.fillStyle = INK.track; x.beginPath(); x.roundRect(pad, y + 50, width, 14, 7); x.fill()
      x.fillStyle = r.color || INK.sea; x.beginPath(); const w = Math.max(width * r.share, 14); x.roundRect(rtl ? pad + width - w : pad, y + 50, w, 14, 7); x.fill()
    })
  }
  ;(spec.lines || []).forEach((l, i) => wrap(l, font(500, 33)).forEach((s, j) => block(i || j ? 46 : 62, y => put(s, pad, y + (i || j ? 34 : 50), font(500, 33), i ? INK.coral : INK.text))))
  // Long texts are made smaller as a whole, so they never reach the link at the bottom or push the scene out.
  const full = blocks.reduce((a, b) => a + b.h, 0), k = Math.min(1, (H - pad - (wide ? 150 : 400)) / full), total = full * k
  // The scene takes the room the text leaves and fades out towards it.
  const art = wide ? [W * .34, 0, W * .66, H] : [0, 0, W, Math.min(H * .72, H - total - pad - 70)], shot = spec.shot?.(Math.round(art[2]), Math.round(art[3]), size === 'post' ? 46 : 0)
  if (shot) {
    wide ? fadeOut(shot, 0, 0, shot.width * .42, 0) : fadeOut(shot, 0, shot.height, 0, shot.height * .7)
    x.drawImage(shot, ...art)
  }
  put(spec.kicker, pad, 104, font(500, 30, 'Unbounded'))
  let y = wide || !shot ? Math.max(140, (H - total) / 2 + 10) : art[3]
  x.save()
  x.translate((rtl ? pad + width : pad) * (1 - k), y * (1 - k)); x.scale(k, k)
  for (const b of blocks) { b.draw(y); y += b.h }
  x.restore()
  put('github.com/getjump/agent-universe', pad, H - (wide ? 50 : 56), font(400, 24), '#6f8f90')
  return c
}

// Inside a claude.ai artifact downloads go through its own API. Everywhere else a plain link works.
const artifact = self.claude?.use ? self.claude.use('downloads').catch(() => null) : null

async function openSaver(spec, name, lang, first) {
  const p = LANGS[lang] || LANGS.en, s = p.save, d = document.createElement('dialog')
  const sizes = [...spec.page ? ['page'] : [], ...spec.big ? Object.keys(SIZES) : []]
  d.className = 'saver'
  d.innerHTML = `<h2>${esc(s.title)}</h2><div class="chips" role="group"${sizes.length < 2 ? ' hidden' : ''}>${sizes.map(k => `<button type="button" data-size="${k}">${esc(s[k])}</button>`).join('')}</div>
    <div class="preview"><img alt=""></div><p role="status"></p><div class="acts"><button type="button" class="main" data-do="save">${esc(s.save)}</button><button type="button" data-do="copy">${esc(s.copy)}</button><button type="button" data-do="share" hidden>${esc(s.share)}</button><button type="button" data-do="close">${esc(s.close)}</button></div>`
  document.body.append(d)
  const status = d.querySelector('p'), img = d.querySelector('img')
  let canvas, size
  const blob = () => new Promise(r => canvas.toBlob(r, 'image/png'))
  const file = async () => new File([await blob()], `${name}-${size}.png`, { type: 'image/png' })
  async function choose(k) {
    size = k
    d.querySelectorAll('[data-size]').forEach(b => b.setAttribute('aria-pressed', b.dataset.size === k))
    canvas = await (k === 'page' ? drawPoster(spec) : drawCard(spec, k, p.dir === 'rtl'))
    d.querySelector('.preview').classList.toggle('long', k === 'page')
    img.src = canvas.toDataURL('image/png')
    img.alt = [spec.big, spec.sub, spec.text || spec.alt].filter(Boolean).join('. ')
    status.textContent = ''
  }
  const act = {
    async save() {
      const f = await file()
      if (artifact) { const api = await artifact; if (!api) throw 0; await api.save({ filename: f.name, data: f }) } else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(f); a.download = f.name; a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 1e4)
      }
      status.textContent = s.saved
    },
    async copy() { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })]); status.textContent = s.copied },
    async share() { await navigator.share({ files: [await file()] }) },
    close() { d.close() },
  }
  d.onclick = e => {
    const b = e.target.closest('button')
    if (e.target === d) d.close()
    else if (b?.dataset.size) choose(b.dataset.size)
    else if (b?.dataset.do) act[b.dataset.do]?.()?.catch?.(x => { if (x?.name !== 'AbortError') status.textContent = s.failed })
  }
  d.onclose = () => d.remove()
  d.querySelector('[data-do=copy]').hidden = !(navigator.clipboard?.write && self.ClipboardItem)
  try { d.querySelector('[data-do=share]').hidden = !navigator.canShare?.({ files: [new File(['x'], 'x.png', { type: 'image/png' })] }) } catch {}
  d.showModal()
  await choose(first || (spec.big ? 'post' : 'page'))
}
