const LOOKS = {
  'claude-code': { flag: 'CC', c: ['#b4532f', '#e8a27c', '#f7e3cf'], prop: 'dome', bar: '#e8946c', ring: '#f2c5a5' },
  omp: { flag: 'omp', c: ['#1d6f75', '#5fc2ae', '#8f7fd6'], prop: 'tree', bar: '#63c7b8', ring: '#a99cf0' },
  codex: { flag: 'Cx', c: ['#3c6fb5', '#8fc1ea', '#f3f7fb'], prop: 'tower', bar: '#8fc1ea' },
  antigravity: { flag: 'agy', c: ['#3b4fa8', '#e06b5a', '#f3c04f'], prop: 'crystal', bar: '#8d9df0', ring: '#f3c04f' },
  gemini: { flag: 'G', c: ['#4a5fd0', '#9db2ff', '#f0c9ff'], prop: 'crystal', bar: '#9db2ff' },
  opencode: { flag: 'OC', c: ['#5b5f52', '#b8bf8c', '#e9ecc9'], prop: 'crystal', bar: '#c9cf98' },
  hermes: { flag: 'H', c: ['#9a6a1c', '#e0b04a', '#fbe7a8'], prop: 'crystal', bar: '#e0b04a' },
  pi: { flag: 'Pi', c: ['#a04a6d', '#df8fae', '#f9dbe6'], prop: 'dome', bar: '#df8fae' },
  cursor: { flag: 'Cu', c: ['#55666b', '#93a5a8', '#d5dfe0'], prop: 'tower', bar: '#93a5a8' },
}
const SPARE = [['#7a4fa0', '#c39be0', '#f1e2fb'], ['#2f7d4f', '#8fd0a0', '#e6f7d8'], ['#a83e4a', '#ee9a94', '#ffe1d6'], ['#2b7f9a', '#86d3e0', '#effbf7'],
  ['#8a6d3b', '#d8bd84', '#fbf2d7'], ['#4c5a9c', '#a7b4ee', '#ecebff'], ['#a3562a', '#f0a868', '#ffeccb'], ['#59716a', '#a9c9bd', '#f0f6ea']]
const PROPS = ['tree', 'dome', 'tower', 'crystal']
function lookOf(id) {
  if (LOOKS[id]) return LOOKS[id]
  const h = [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7), c = SPARE[h % SPARE.length]
  return { flag: id.slice(0, 2).replace(/^./, x => x.toUpperCase()), c, prop: PROPS[(h >>> 4) % 4], bar: c[1] }
}

async function makeScene(stage, tagsBox, D, onPick) {
  const T = await import('https://cdn.jsdelivr.net/npm/three@0.186.0/build/three.module.min.js')
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches
  const R = new T.WebGLRenderer({ antialias: true, alpha: true })
  R.setPixelRatio(Math.min(devicePixelRatio, 2))
  stage.prepend(R.domElement)
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(42, 1, .05, 400), UP = new T.Vector3(0, 1, 0)
  let seed = 7
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const pickOne = a => a[rnd() * a.length | 0]
  const direction = () => { const z = rnd() * 2 - 1, a = rnd() * 6.283, r = Math.sqrt(1 - z * z); return new T.Vector3(r * Math.cos(a), z, r * Math.sin(a)) }

  scene.add(new T.HemisphereLight('#cfeeea', '#2a4660', 1.35), new T.PointLight('#fff0d8', 3.2, 0, 0))
  const fill = new T.DirectionalLight('#dff3f0', .75)
  scene.add(fill, fill.target)

  const noise = (v, s) => (Math.sin(v.x * 2.1 + s) + Math.sin(v.y * 2.9 + s * 1.7) + Math.sin(v.z * 2.4 - s) + .6 * Math.sin((v.x + v.y) * 5.2 + s * 2) + .6 * Math.sin((v.z - v.y) * 4.7 - s * 3)) / 3
  function ball(colors, s, detail, bump) {
    const g = new T.IcosahedronGeometry(1, detail), p = g.attributes.position, col = new Float32Array(p.count * 3)
    const v = new T.Vector3(), mid = new T.Vector3(), cs = colors.map(c => new T.Color(c))
    for (let i = 0; i < p.count; i += 3) {
      mid.set(0, 0, 0)
      for (let j = 0; j < 3; j++) mid.add(v.fromBufferAttribute(p, i + j))
      const n = noise(mid.normalize(), s), c = cs[n < -.22 ? 0 : n < .34 ? 1 : 2]
      for (let j = 0; j < 3; j++) {
        v.fromBufferAttribute(p, i + j).normalize()
        v.multiplyScalar(1 + bump * noise(v, s))
        p.setXYZ(i + j, v.x, v.y, v.z)
        c.toArray(col, (i + j) * 3)
      }
    }
    g.setAttribute('color', new T.BufferAttribute(col, 3))
    g.computeVertexNormals()
    return new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .85 }))
  }
  const SHAPE = { tree: () => new T.ConeGeometry(.045, .17, 6), dome: () => new T.SphereGeometry(.05, 8, 6), tower: () => new T.BoxGeometry(.045, .2, .045), crystal: () => new T.OctahedronGeometry(.06) }
  function scatter(group, kind, color, s, n) {
    const mesh = new T.InstancedMesh(SHAPE[kind](), new T.MeshStandardMaterial({ color, flatShading: true, roughness: .7 }), n), o = new T.Object3D()
    for (let i = 0; i < n; i++) {
      const d = direction(), k = .6 + rnd() * .9
      o.position.copy(d).multiplyScalar(1 + .06 * noise(d, s) + (kind === 'dome' ? 0 : .05 * k))
      o.quaternion.setFromUnitVectors(UP, d)
      o.scale.setScalar(k)
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
    }
    group.add(mesh)
  }
  function canvasTexture(w, h, draw) {
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    draw(c.getContext('2d'))
    const t = new T.CanvasTexture(c)
    t.colorSpace = T.SRGBColorSpace
    return t
  }
  function flag(group, text, color) {
    const map = canvasTexture(256, 160, x => {
      x.fillStyle = '#fbf6ea'; x.fillRect(0, 0, 256, 160)
      x.fillStyle = color; x.font = '700 78px Unbounded,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'
      x.fillText(text, 128, 84, 220)
    })
    const pole = new T.Mesh(new T.CylinderGeometry(.012, .012, .62, 6), new T.MeshStandardMaterial({ color: '#f6f0e3' }))
    pole.position.y = 1.28
    const cloth = new T.Mesh(new T.PlaneGeometry(.44, .275, 6, 1), new T.MeshBasicMaterial({ map, side: T.DoubleSide })), p = cloth.geometry.attributes.position
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 11) * .025)
    cloth.position.set(.23, 1.44, 0)
    const g = new T.Group()
    g.add(pole, cloth)
    group.add(g)
    return g
  }
  function glow(size, stops) {
    const map = canvasTexture(256, 256, x => {
      const g = x.createRadialGradient(128, 128, 0, 128, 128, 128)
      stops.forEach(([o, c]) => g.addColorStop(o, c))
      x.fillStyle = g; x.fillRect(0, 0, 256, 256)
    })
    const s = new T.Sprite(new T.SpriteMaterial({ map, transparent: true, depthWrite: false, blending: T.AdditiveBlending }))
    s.scale.setScalar(size)
    return s
  }
  function dust(n, at, size, opacity = 1) {
    const p = new Float32Array(n * 3), c = new Float32Array(n * 3), k = new T.Color()
    for (let i = 0; i < n; i++) { const [x, y, z, h] = at(i); p.set([x, y, z], i * 3); k.set(h).toArray(c, i * 3) }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.BufferAttribute(p, 3))
    g.setAttribute('color', new T.BufferAttribute(c, 3))
    return new T.Points(g, new T.PointsMaterial({ size, vertexColors: true, transparent: true, opacity, depthWrite: false }))
  }

  scene.add(dust(1800, () => { const d = direction().multiplyScalar(90 + rnd() * 70); return [d.x, d.y, d.z, pickOne(['#f6f0e3', '#a9d8d2', '#ffc3a8'])] }, .42))
  const galaxies = [[-52, 24, -60, '#ff9d84', '#7fd0c6'], [58, 30, -50, '#b7a8f2', '#f6f0e3'], [-40, -30, -74, '#63c7b8', '#f7e3cf'], [46, -34, 60, '#ffc3a8', '#8fc1ea'], [-60, 20, 56, '#8fc1ea', '#ff9d84']].map(([x, y, z, a, b]) => {
    const g = dust(900, i => { const r = Math.sqrt(rnd()) * 11, t = r * .62 + i % 2 * Math.PI + (rnd() - .5) * .7; return [Math.cos(t) * r, Math.sin(t) * r, (rnd() - .5) * .8, r < 4 ? a : b] }, .26, .8)
    g.position.set(x, y, z)
    g.lookAt(x * .2 + 14, y * .2 + 10, 0)
    scene.add(g)
    return g
  })
  const star = new T.Mesh(new T.IcosahedronGeometry(2.5, 6), new T.MeshBasicMaterial({ color: '#ffd9a0' }))
  scene.add(star, glow(13, [[0, 'rgba(255,190,130,.95)'], [.35, 'rgba(255,132,102,.38)'], [1, 'rgba(255,100,80,0)']]))

  const most = D.agents[0].tok || 1, ORBITS = [7.4, 11.8, 16.4, 18.9, 20.6, 22, 23.4], ANGLES = [1.15, 3.5, 5.3, .2, 2.3, 4.4, 5.9]
  const planets = D.agents.map((a, i) => {
    const L = lookOf(a.id), r = Math.max(1.86 * Math.cbrt(a.tok / most), .16), g = new T.Group(), b = new T.Group(), s = i * 3.7 + 1.3, big = i < 3, orbit = ORBITS[i] ?? 24.6 + (i - 7) * 1.2
    b.add(ball(L.c, s, big ? 14 : 6, .055))
    scatter(b, L.prop, L.c[2], s, big ? 70 : 16)
    scatter(b, 'dome', L.c[1], s, big ? 40 : 8)
    const cloth = flag(b, L.flag, L.c[0])
    g.add(b)
    if (L.ring) {
      const m = new T.Mesh(new T.RingGeometry(1.42, 1.62, 72), new T.MeshBasicMaterial({ color: L.ring, transparent: true, opacity: .55, side: T.DoubleSide }))
      m.rotation.set(1.25, .25, 0)
      g.add(m)
    }
    const moons = a.models.slice(0, big ? 4 : 0).map((m, j) => {
      const o = ball([L.c[0], L.c[2], L.c[1]], j * 5.1 + i, 4, .08)
      o.scale.setScalar(Math.max(.3 * Math.cbrt(m.tok / a.tok), .05))
      o.userData = { r: 1.95 + j * .42, a: j * 2.2 + .6, s: .16 - j * .025, y: j % 2 ? -.12 : .14 }
      g.add(o)
      return o
    })
    const path = Array.from({ length: 161 }, (_, k) => new T.Vector3(Math.cos(k / 160 * Math.PI * 2) * orbit, 0, Math.sin(k / 160 * Math.PI * 2) * orbit))
    scene.add(new T.Line(new T.BufferGeometry().setFromPoints(path), new T.LineBasicMaterial({ color: '#4d7d82', transparent: true, opacity: .45 })), g)
    const tag = document.createElement('span')
    tag.textContent = a.name
    tagsBox.append(tag)
    return { a, g, b, r, k: 1, moons, tag, cloth, angle: ANGLES[i] ?? i * 2.4, orbit }
  })
  const sessions = Math.min(9000, D.agents.reduce((x, a) => x + a.sessions, 0))
  const belt = dust(sessions, () => { const t = rnd() * 6.283, r = 14.1 + (rnd() + rnd() - 1) * .75; return [Math.cos(t) * r, (rnd() - .5) * .5, Math.sin(t) * r, pickOne(['#f2c5a5', '#a9d8d2', '#f6f0e3'])] }, sessions < 600 ? .16 : .075, .95)
  scene.add(belt)

  const bars = new T.InstancedMesh(new T.BoxGeometry(.052, 1, .16), new T.MeshBasicMaterial({ color: '#fff' }), 366), o = new T.Object3D(), ring = new T.Group(), tone = new T.Color()
  let bigAngle = 0
  for (let i = 0; i < 366; i++) {
    const d = new Date(Date.UTC(D.year, 0, 1 + i)).toISOString().slice(0, 10), t = -i / 366 * Math.PI * 2, v = Object.values(D.days[d] || {}).reduce((a, b) => a + b, 0)
    const h = v ? Math.max(v / D.big.tok * 2.6, .03) : .02
    o.position.set(Math.cos(t) * 4.1, h / 2, Math.sin(t) * 4.1)
    o.scale.set(1, h, 1)
    o.rotation.y = -t + Math.PI / 2
    o.updateMatrix()
    bars.setMatrixAt(i, o.matrix)
    bars.setColorAt(i, tone.set(d === D.big.day ? '#ffffff' : v ? '#ffa184' : '#2f8a86'))
    if (d === D.big.day) bigAngle = t
  }
  ring.add(bars)
  scene.add(ring)

  const mainAgent = Object.entries(D.models[0]?.agents || {}).sort((a, b) => b[1] - a[1])[0]?.[0]
  const tmp = new T.Vector3()
  function pose(view, aspect, wide, yaw, pos, look) {
    const n = wide ? 1 : Math.max(1, .95 / aspect)
    const around = (a, k, y) => { pos.set(Math.sin(a + yaw) * k, y, Math.cos(a + yaw) * k); look.set(0, 0, 0) }
    if (view === 'far') return around(.5, 44 * n ** .5, 20 * n ** .5)
    if (view === 'system') { const k = 34 * n ** .72; return around(.2, k, k * (wide ? .62 : 1.05)) }
    if (view === 'side') { const k = 26 * n ** .7; return around(1.6, k, k * (wide ? .62 : 1.05)) }
    if (view === 'star') { const k = 13 * n ** .9; around(2.6, k, k * .28); look.y = .4; return }
    if (view === 'ring') { const k = 10.5 * n ** 1.1; around(-bigAngle + Math.PI / 2 - .55, k, k * .42); look.y = .7; return }
    const p = planets.find(p => p.a.id === (view === 'moon' ? mainAgent : view)) || planets[0], moon = view === 'moon' && p.moons[0]
    // A moon is seen from outside its orbit, so the planet never stands in front of it.
    if (moon) tmp.copy(moon.getWorldPosition(look)).sub(p.g.position)
    else tmp.copy(p.g.position).negate()
    tmp.y = 0
    tmp.normalize().applyAxisAngle(UP, .85 + yaw)
    tmp.y = .34
    tmp.normalize()
    if (moon) pos.copy(look).addScaledVector(tmp, p.r * 1.9 * n ** .7)
    else { look.copy(p.g.position); look.y += p.r * .16; pos.copy(look).addScaledVector(tmp, p.r * 5.1 * n ** .85) }
  }
  let t = 0, view = 'far', tags = false
  function arrange(v, k) {
    const on = v === 'ring', near = (x, to) => x + (to - x) * k
    planets.forEach((p, i) => {
      const a = p.angle + t * .016 / (1 + i * .4)
      p.g.position.set(Math.cos(a) * p.orbit, 0, Math.sin(a) * p.orbit)
      p.b.rotation.y = t * .12 + i
      p.k = near(p.k, on && i < 2 ? .001 : 1)
      p.g.scale.setScalar(p.r * p.k)
      p.moons.forEach(m => { const u = m.userData, b = u.a + t * u.s; m.position.set(Math.cos(b) * u.r, u.y, Math.sin(b) * u.r); m.rotation.y = t * .2 })
      p.g.updateMatrixWorld(true)
    })
    belt.rotation.y = t * .01
    star.rotation.y = t * .05
    star.scale.setScalar(near(star.scale.x, on ? .55 : 1))
    ring.scale.y = near(ring.scale.y, on ? 1 : .001)
    ring.scale.x = ring.scale.z = ring.scale.y < .01 ? .001 : 1
  }
  function render(pos, look) {
    cam.position.copy(pos)
    cam.lookAt(look)
    cam.updateMatrixWorld()
    fill.position.copy(pos)
    fill.target.position.copy(look)
    fill.target.updateMatrixWorld()
    for (const p of planets) p.cloth.rotation.y = Math.atan2(pos.x - p.g.position.x, pos.z - p.g.position.z) - p.b.rotation.y
    R.render(scene, cam)
  }

  let W = 1, H = 1, wide = false
  function fit() {
    W = stage.clientWidth; H = stage.clientHeight; wide = innerWidth >= 900
    R.setSize(W, H, false)
    cam.aspect = W / H
    wide ? cam.setViewOffset(W, H, -W * .2, 0, W, H) : cam.setViewOffset(W, H, 0, H * .2, W, H)
    cam.updateProjectionMatrix()
  }
  new ResizeObserver(() => { fit(); frame(0) }).observe(stage)

  const pos = new T.Vector3(0, 30, 70), look = new T.Vector3(), want = new T.Vector3(), wantLook = new T.Vector3()
  let yaw = 0, yawTo = 0, jump = true
  function frame(dt) {
    if (!still) t += dt
    yaw += (yawTo - yaw) * (still ? 1 : Math.min(1, dt * 8))
    galaxies.forEach((g, i) => g.rotateZ(still ? 0 : dt * .02 * (i % 2 ? 1 : -1)))
    const now = still || jump
    arrange(view, now ? 1 : Math.min(1, dt * 4))
    pose(view, W / H, wide, yaw, want, wantLook)
    const k = now ? 1 : 1 - Math.exp(-dt * 2.6)
    pos.lerp(want, k); look.lerp(wantLook, k)
    jump = false
    render(pos, look)
    for (const p of planets) {
      p.tag.hidden = true
      if (!tags) continue
      tmp.copy(p.g.position); tmp.y += p.r * 1.9 + .25; tmp.project(cam)
      p.tag.hidden = tmp.z > 1
      p.tag.style.transform = `translate(${(tmp.x + 1) / 2 * W}px,${(1 - tmp.y) / 2 * H}px) translate(-50%,-100%)`
    }
  }

  let down = null
  const cv = R.domElement
  cv.onpointerdown = e => { down = { x: e.clientX, y: e.clientY, moved: 0, yaw: yawTo }; try { cv.setPointerCapture(e.pointerId) } catch {} }
  cv.onpointermove = e => { if (down) { down.moved = Math.max(down.moved, Math.hypot(e.clientX - down.x, e.clientY - down.y)); yawTo = down.yaw - (e.clientX - down.x) * .006 } }
  cv.onpointercancel = () => { down = null }
  cv.onpointerup = e => {
    if (down?.moved < 8) {
      const box = cv.getBoundingClientRect(), v = new T.Vector3()
      let hit = null, best = 34
      for (const p of planets) {
        v.copy(p.g.position).project(cam)
        const radius = p.r / p.g.position.distanceTo(cam.position) / Math.tan(cam.fov * Math.PI / 360) * H / 2
        const d = Math.hypot((v.x + 1) / 2 * W - (e.clientX - box.left), (1 - v.y) / 2 * H - (e.clientY - box.top)) - radius
        if (v.z < 1 && d < best) { best = d; hit = p }
      }
      if (hit) onPick(hit.a)
    }
    down = null
  }

  fit()
  let last = 0
  R.setAnimationLoop(n => { const dt = Math.min(Math.max((n - last) / 1000, 0), .05); last = n; if (stage.getBoundingClientRect().bottom > 0) frame(dt) })

  return {
    go(v, withTags) { view = v; tags = !!withTags; yawTo = 0 },
    // A still of any view for the image cards, moved down by `drop` pixels. The screen keeps its own camera.
    shot(v, w, h, drop = 0) {
      const keep = [planets.map(p => p.k), star.scale.x, ring.scale.y], p = new T.Vector3(), l = new T.Vector3(), c = document.createElement('canvas'), ratio = R.getPixelRatio()
      c.width = w; c.height = h
      R.setPixelRatio(1)
      R.setSize(w, h, false)
      cam.aspect = w / h
      cam.setViewOffset(w, h, 0, -drop, w, h)
      cam.updateProjectionMatrix()
      arrange(v, 1)
      pose(v, w / h, false, yaw, p, l)
      render(p, l)
      c.getContext('2d').drawImage(cv, 0, 0)
      planets.forEach((p, i) => { p.k = keep[0][i] })
      star.scale.setScalar(keep[1])
      ring.scale.y = keep[2]
      R.setPixelRatio(ratio)
      fit()
      frame(0)
      return c
    },
  }
}
