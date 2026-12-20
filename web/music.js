// The film's own track, made of oscillators and noise, so it can be posted anywhere. `marks` are the beats where a month changes.
async function makeMusic({ bpm = 124, beats = 56, marks = [], rate = 48000 } = {}) {
  const B = 60 / bpm, C = new OfflineAudioContext(2, Math.ceil(beats * B * rate), rate), hz = m => 440 * 2 ** ((m - 69) / 12)
  let seed = 5
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const noise = C.createBuffer(2, rate * 4, rate), space = C.createBuffer(2, rate * 3.2, rate)
  for (let c = 0; c < 2; c++) { const a = noise.getChannelData(c), b = space.getChannelData(c); for (let i = 0; i < a.length; i++) a[i] = rnd() * 2 - 1; for (let i = 0; i < b.length; i++) b[i] = (rnd() * 2 - 1) * (1 - i / b.length) ** 3.2 * Math.min(1, i / 900) }
  const gain = (v, to) => { const g = C.createGain(); g.gain.value = v; if (to) g.connect(to); return g }
  const filter = (type, f, q, to) => { const b = C.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b }
  const drive = (k, to) => { const s = C.createWaveShaper(); s.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh((i / 1024 - 1) * k) / Math.tanh(k)); s.oversample = '4x'; s.connect(to); return s }
  const squash = C.createDynamicsCompressor()
  squash.threshold.value = -17; squash.ratio.value = 4; squash.attack.value = .004; squash.release.value = .12
  const level = gain(1, drive(1.7, C.destination)), air = filter('highshelf', 3200, .7, level)
  air.gain.value = 8; squash.connect(air)
  for (const [b, v, how] of [[0, .42], [15.4, .62, 1], [15.5, 1], [43.9, 1], [44, .8], [47.9, 1, 1]]) level.gain[how ? 'linearRampToValueAtTime' : 'setValueAtTime'](v, b * B)
  const drums = gain(.95, squash), duck = gain(1, squash), verb = C.createConvolver(), wet = gain(.5, duck)
  verb.buffer = space; verb.connect(wet)
  const osc = (type, f, from, to, out, detune = 0) => { const o = C.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune; o.connect(out); o.start(from); o.stop(to); return o }
  const hiss = (from, len, out, at = 0) => { const s = C.createBufferSource(); s.buffer = noise; s.loop = true; s.connect(out); s.start(from, at || rnd() * 3); s.stop(from + len); return s }
  const env = (from, peak, attack, len, out) => { const g = gain(0, out); g.gain.setValueAtTime(0, from); g.gain.linearRampToValueAtTime(peak, from + attack); g.gain.exponentialRampToValueAtTime(.0008, from + len); return g }

  const kicks = []
  const kick = (b, v = 1) => {
    const t = b * B, g = env(t, 1 * v, .002, .34, drive(2.2, drums)), o = osc('sine', 180, t, t + .36, g)
    o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(52, t + .075); o.frequency.exponentialRampToValueAtTime(43, t + .33)
    hiss(t, .02, env(t, .35 * v, .001, .018, filter('highpass', 2500, .7, drums)))
    kicks.push(t)
  }
  const clap = (b, v = 1) => { const t = b * B, f = filter('bandpass', 1750, .8, drums); for (const d of [0, .011, .023]) hiss(t + d, .2, env(t + d, 1 * v, .001, d > .02 ? .17 : .02, f)); hiss(t, .3, env(t, .4 * v, .001, .26, verb)) }
  const hat = (b, v, len = .04) => hiss(b * B, len + .02, env(b * B, v, .001, len, filter('highpass', 8200, .8, drums)))
  const clang = (b, note, v = .2, len = .7) => { // struck metal
    const t = b * B, g = env(t, v, .001, len, duck)
    g.connect(verb)
    for (const [r, k] of [[1, 1], [2.76, .6], [5.4, .35], [8.93, .18]]) { const m = osc('sine', hz(note) * r * 1.41, t, t + len, gain(hz(note) * r * .9 * k, null)), c = osc('sine', hz(note) * r, t, t + len, gain(k * .5, g)); m.disconnect(); const d = env(t, hz(note) * 2.2 * k, .001, len * .4, c.frequency); m.connect(d) }
  }
  const boom = (b, v = 1) => { const t = b * B, o = osc('sine', 70, t, t + 2.6, env(t, .75 * v, .003, 2.4, squash)); o.frequency.exponentialRampToValueAtTime(27, t + 1.6); hiss(t, 2.6, env(t, .3 * v, .002, 2.4, filter('lowpass', 5200, .5, squash))); hiss(t, 1, env(t, .22 * v, .002, .9, verb)) }
  const swell = (from, to, v, low = 300, high = 9000) => { const a = from * B, z = to * B, g = gain(0, squash), f = filter('bandpass', low, 1.1, g); g.gain.setValueAtTime(.0005, a); g.gain.exponentialRampToValueAtTime(v, z - .01); g.gain.setValueAtTime(0, z); f.frequency.setValueAtTime(low, a); f.frequency.exponentialRampToValueAtTime(high, z); hiss(a, z - a, f) }

  const CHORDS = { i: [54, 57, 61, 66], VI: [50, 57, 62, 66], V: [49, 56, 61, 65], II: [55, 59, 62, 67], iv: [47, 54, 59, 62] }, ROOT = { i: 30, VI: 26, V: 25, II: 31, iv: 35 }
  const voice = (notes, from, to, v, bright = 1, out = duck) => { // a choir: saws through the resonances of "ah"
    const a = from * B, z = to * B, g = gain(0, out)
    g.connect(gain(.55, verb))
    g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(v, a + Math.min(.35, (z - a) * .3)); g.gain.setValueAtTime(v, Math.max(a + .36, z - .18)); g.gain.linearRampToValueAtTime(0, z + .05)
    const mouths = [[720, 7, 1], [1180, 9, .6], [2750, 10, .32 * bright], [3600, 9, .16 * bright]].map(([f, q, k]) => filter('bandpass', f, q, gain(k * 2.2, g)))
    for (const n of notes) for (const d of [-13, 0, 12]) { const mid = gain(.12); mouths.forEach(m => mid.connect(m)); const o = osc('sawtooth', hz(n), a, z + .1, mid, d + (rnd() - .5) * 5), lfo = osc('sine', 5.1 + rnd(), a, z + .1, gain(6, o.detune)); lfo.detune.value = 0 }
  }
  const sing = (line, at, v) => { // one gliding voice
    let t = at
    const a = at * B, z = (at + line.reduce((s, [, d]) => s + d, 0)) * B, g = gain(v, duck), o = [-9, 8, 0].map((d, i) => osc(i === 2 ? 'triangle' : 'sawtooth', 440, a, z + .2, null ?? gain(i === 2 ? .5 : .3), d))
    g.connect(gain(.8, verb))
    const out = [[820, 6, 1], [1250, 8, .8], [2900, 9, .5]].map(([f, q, k]) => filter('bandpass', f, q, gain(k * 1.7, g))), amp = gain(0)
    out.forEach(m => amp.connect(m))
    o.forEach((x, i) => { x.disconnect(); const k = gain(i === 2 ? .5 : .3, amp); x.connect(k); osc('sine', 5.6, a, z + .2, gain(13, x.detune)) })
    for (const [n, d] of line) { const s = t * B; if (n) { o.forEach(x => { x.frequency.setTargetAtTime(hz(n), s, .018) }); amp.gain.setTargetAtTime(1, s, .012); amp.gain.setTargetAtTime(.0, s + d * B * .82, .05) } t += d }
  }
  const pluck = (b, n, v, cutoff, len = .2, pan = 0) => {
    const t = b * B, p = C.createStereoPanner(), g = env(t, v, .002, len, p), f = filter('lowpass', cutoff, 5, g)
    p.pan.value = pan; p.connect(duck); p.connect(gain(.3, verb))
    f.frequency.setValueAtTime(cutoff, t); f.frequency.exponentialRampToValueAtTime(Math.max(200, cutoff * .22), t + len)
    for (const d of [-14, -5, 6, 15]) osc('sawtooth', hz(n), t, t + len + .02, f, d)
  }
  const bass = (b, n, v = 1, len = .2) => {
    const t = b * B, g = env(t, .8 * v, .003, B * len * 1.15 + .05, duck), f = filter('lowpass', 900, 7, drive(2.4, g))
    f.frequency.setValueAtTime(1500 * v, t); f.frequency.exponentialRampToValueAtTime(130, t + B * len)
    osc('sawtooth', hz(n + 12), t, t + B * len + .06, f); osc('square', hz(n), t, t + B * len + .06, gain(.55, f))
  }

  // Build: a drone, a pulse that doubles its speed, metal on every new month, then half a beat of nothing.
  const low = gain(0, duck), lowF = filter('lowpass', 160, 3, low)
  low.gain.setValueAtTime(0, 0); low.gain.linearRampToValueAtTime(.045, 2 * B); low.gain.linearRampToValueAtTime(.085, 15.4 * B); low.gain.linearRampToValueAtTime(0, 15.5 * B)
  lowF.frequency.setValueAtTime(110, 0); lowF.frequency.exponentialRampToValueAtTime(1500, 15.5 * B)
  for (const [n, d] of [[30, 0], [30, 9], [42, -7], [37, 4]]) osc('sawtooth', hz(n), 0, 15.5 * B, lowF, d)
  voice([54, 61], 2, 8, .2, .5); voice([55, 62, 66], 8, 12, .34, .8); voice([53, 61, 65, 68], 12, 15.5, .6, 1.2)
  for (let i = 0; i < 12; i++) if (rnd() < .8) pluck(.5 + i * .25, 78 + [0, 1, 7, 12][rnd() * 4 | 0], .05, 3800, .09, rnd() * 1.6 - .8)
  for (let b = 2, i = 0; b < 15.45; i++) { const d = b < 6 ? .5 : b < 12 ? .25 : b < 14 ? .25 : .125, up = (b - 2) / 13.5; pluck(b, [54, 61, 66, 69, 67, 66, 61, 57][i % 8] + (b >= 12 ? 12 : 0), .05 + .1 * up, 500 + 5200 * up ** 1.8, .17, i % 2 ? .5 : -.5); b += d }
  for (const m of marks) if (m > .1 && m < 15.5) { clang(m, 54 + [0, 7, 1, 8, 12][Math.round(m * 4) % 5], .22, .9); kick(m, .62) }
  for (let b = 12; b < 15.45;) { const k = (b - 12) / 3.5; clap(b, .25 + .55 * k); b += b < 13 ? .5 : b < 14.5 ? .25 : .125 }
  swell(6, 15.5, .6); swell(13.5, 15.5, .5, 1500, 12000)

  // Drop.
  const ORDER = ['i', 'i', 'VI', 'V', 'i', 'II', 'iv', 'V']
  boom(16); boom(48, 1.1)
  for (let bar = 0; bar < 7; bar++) {
    const at = 16 + bar * 4, c = ORDER[bar], rush = bar === 6
    for (let i = 0; i < 4; i++) { kick(at + i); if (i % 2) clap(at + i); hat(at + i + .5, .75, .12); for (const s of [0, .25, .75]) hat(at + i + s, .3) }
    for (let i = 0; i < 16; i++) if (i % 4) bass(at + i / 4, ROOT[c] + (i % 16 === 14 ? 12 : 0), i % 4 === 2 ? 1 : .86)
    const up = [0, 2, 1, 3, 2, 3, 1, 2, 3, 1, 2, 0, 3, 2, 3, 1]
    for (let i = 0; i < 16; i++) pluck(at + i / 4, CHORDS[c][up[i]] + 12 + (i % 8 > 5 ? 12 : 0), i % 4 ? .24 : .16, 3600 + bar * 600 + (i % 4) * 300, .2, i % 2 ? .45 : -.45)
    voice(CHORDS[c], at, at + 4, .42, 1.5)
    if (bar === 1 || bar === 2) for (let i = 0; i < 4; i++) clang(at + i, [66, 73, 67, 78][i], .2, .6)
    if (rush) for (let i = 0; i < 8; i++) { clap(at + i / 2, .5); clang(at + i / 2, 66 + (i * 5) % 12, .13, .3) }
    if (bar % 2) for (const s of [3.5, 3.75]) clap(at + s, .4)
  }
  sing([[73, 1.5], [76, .5], [78, 2], [80, 1], [78, 1], [76, 1], [73, 1], [74, 2], [78, 1], [81, 1], [80, 2], [77, 2], [85, 1.5], [83, .5], [81, 1], [80, 1], [79, 2], [83, 1], [81, 1], [78, 1], [74, 1], [78, .5], [81, .5], [83, 1]], 16, .34)

  // The bass leaves for a bar, the counter runs, then the last hit.
  voice(CHORDS.V, 44, 47.7, .95, 1.3)
  for (let i = 0, b = 44; b < 47.7; i++) { const k = (b - 44) / 3.7; pluck(b, 61 + [0, 4, 7, 12, 16, 12, 7, 4][i % 8] + (k > .5 ? 12 : 0), (.12 + .16 * k), 1200 + 6000 * k, .13, i % 2 ? .6 : -.6); b += k < .4 ? .25 : .125 }
  swell(44, 47.75, 1.1, 400, 11000)
  for (let b = 45; b < 47.7; b += b < 46.5 ? .25 : .125) clap(b, .12 + (b - 45) * .16)
  for (let i = 0; i < 4; i++) { kick(48 + i); if (i % 2) clap(48 + i); hat(48.5 + i, .75, .12); for (const s of [.25, .5, .75]) bass(48 + i + s, 30) ; for (let k = 0; k < 4; k++) pluck(48 + i + k / 4, CHORDS.i[(i + k * 3) % 4] + 12, .2, 5200 - i * 500, .22, k % 2 ? .5 : -.5) }
  voice([54, 61, 66, 69], 48, 54.8, .85, 1); sing([[85, 2], [81, 1], [80, 1], [78, 3]], 48, .3)
  kick(52); clang(52, 66, .24, 2); clang(54, 54, .16, 1.6); boom(52, .6)

  // Everything musical steps back under each kick.
  for (const t of [...new Set(kicks)].sort((a, b) => a - b)) if (t >= 15.9 * B) { duck.gain.setValueAtTime(.3, t); duck.gain.linearRampToValueAtTime(1, t + B * .5) }
  const out = await C.startRendering(), end = out.length, fade = rate * .35 | 0
  let peak = 0
  for (let c = 0; c < 2; c++) for (const v of out.getChannelData(c)) peak = Math.max(peak, Math.abs(v))
  for (let c = 0; c < 2; c++) { const d = out.getChannelData(c); for (let i = 0; i < end; i++) d[i] *= .8 / peak * Math.min(1, (end - i) / fade) }
  return out
}

// Finds the tempo and the drop of any song: the beat grid that meets most attacks, then the bar where the bass comes back strongest.
async function readSong(file, after = 0) {
  const rate = 22050, C = new OfflineAudioContext(1, 1, rate), song = await C.decodeAudioData(await file.arrayBuffer())
  const band = async (type, f) => { const O = new OfflineAudioContext(1, song.length, rate), s = O.createBufferSource(), b = O.createBiquadFilter(); s.buffer = song; b.type = type; b.frequency.value = f; s.connect(b).connect(O.destination); s.start(); return (await O.startRendering()).getChannelData(0) }
  const HOP = 220, dt = HOP / rate, level = d => Float32Array.from({ length: d.length / HOP | 0 }, (_, i) => { let s = 0; for (let j = i * HOP; j < (i + 1) * HOP; j++) s += d[j] * d[j]; return Math.sqrt(s / HOP) })
  const [low, high] = [level(await band('lowpass', 130)), level(await band('highpass', 2000))]
  return { ...beatGrid(low, high, dt, after), song }
}
function beatGrid(low, high, dt, after = 0) {
  const rise = a => a.map((v, i) => i ? Math.max(0, Math.log(.003 + v) - Math.log(.003 + a[i - 1])) : 0), a = rise(low), b = rise(high), on = a.map((v, i) => v * 1.5 + b[i]), n = on.length
  const from = Math.max(0, Math.min(after, n * dt - 60)) / dt | 0, to = Math.min(n, from + 90 / dt | 0)
  const score = (bpm, phase) => { const p = 60 / bpm / dt; let s = 0, k = 0; for (let t = from + phase * p; t < to - 2; t += p, k++) { const i = Math.round(t); s += Math.max(on[i - 1] || 0, on[i], on[i + 1]) } return s / k }
  let best = [-1]
  const search = (lo, hi, d, parts) => { for (let bpm = lo; bpm <= hi; bpm += d) for (let f = 0; f < 1; f += 1 / parts) { const s = score(bpm, f) * (bpm < 84 || bpm > 168 ? .9 : 1); if (s > best[0]) best = [s, bpm, f] } }
  search(76, 180, .25, 24); search(best[1] - .4, best[1] + .4, .02, 60)
  const [, bpm, f] = best, p = 60 / bpm, first = from * dt + f * p, sum = (t, len) => { let s = 0; for (let i = t / dt | 0; i < (t + len) / dt && i < n; i++) s += low[i]; return s / (len / dt) }
  let drop = null
  for (let t = first; t < n * dt - 24 * p; t += p) {
    if (t < Math.max(after, 16 * p)) continue
    const gain = sum(t, 8 * p) - sum(t - 4 * p, 4 * p) + (sum(t, p) - sum(t - p, p)) * .8, attack = Math.max(...[-2, -1, 0, 1, 2].map(j => a[(t / dt | 0) + j] || 0))
    if (!drop || gain * (1 + attack * .25) > drop.g) drop = { t, g: gain * (1 + attack * .25) }
  }
  return { bpm: Math.round(bpm * 100) / 100, drop: drop ? drop.t : first }
}
export { makeMusic, readSong, beatGrid }
