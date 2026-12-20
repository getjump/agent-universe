// Packs encoded H.264 and AAC into an MP4 file with the index in front, so that phones and social networks open it at once.
function makeMp4({ video, audio }) {
  const text = s => [...s].map(c => c.charCodeAt(0)), n = (v, k) => Array.from({ length: k }, (_, i) => Math.floor(v / 256 ** (k - 1 - i)) & 255)
  const box = (type, ...parts) => { const body = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let at = 0; for (const p of parts) { body.set(p, at); at += p.length } const out = new Uint8Array(body.length + 8); out.set(n(out.length, 4)); out.set(text(type), 4); out.set(body, 8); return out }
  const full = (type, flags, ...parts) => box(type, n(flags, 4), ...parts)
  const unity = [...n(65536, 4), ...n(0, 12), ...n(65536, 4), ...n(0, 12), ...n(0x40000000, 4)], SCALE = 1000
  const runs = list => { const out = []; for (const v of list) out.at(-1)?.[1] === v ? out.at(-1)[0]++ : out.push([1, v]); return out }
  const tracks = [video, audio].filter(Boolean)
  function trak(t, id, offset) {
    const len = t.chunks.reduce((s, c) => s + c.duration, 0), ms = Math.round(Math.min(t.seconds ?? Infinity, (len - (t.skip || 0)) / t.scale) * SCALE)
    const entry = t === video
      ? box('avc1', n(0, 6), n(1, 2), n(0, 16), n(t.width, 2), n(t.height, 2), n(0x480000, 4), n(0x480000, 4), n(0, 4), n(1, 2), n(0, 32), n(24, 2), n(0xffff, 2), box('avcC', t.config), box('colr', text('nclx'), n(1, 2), n(1, 2), n(t.matrix, 2), [t.fullRange ? 128 : 0]))
      : box('mp4a', n(0, 6), n(1, 2), n(0, 8), n(t.channels, 2), n(16, 2), n(0, 4), n(t.scale * 65536, 4), full('esds', 0, [3, 25 + t.config.length - 2 + 0, 0, id, 0, 4, 17 + t.config.length - 2 + 0, 64, 21, 0, 0, 0], n(t.bitrate, 4), n(t.bitrate, 4), [5, t.config.length], t.config, [6, 1, 2]))
    const keys = t.chunks.flatMap((c, i) => c.key ? [i + 1] : []), time = runs(t.chunks.map(c => c.duration))
    let decode = 0
    const shift = t.chunks.map(c => { const d = c.time - decode; decode += c.duration; return d }), reorder = shift.some(Boolean) && t === video
    return box('trak',
      full('tkhd', 3, n(0, 8), n(id, 4), n(0, 4), n(ms, 4), n(0, 8), n(0, 4), n(t === audio ? 256 : 0, 2), n(0, 2), unity, n((t.width || 0) * 65536, 4), n((t.height || 0) * 65536, 4)),
      box('edts', full('elst', 0, n(1, 4), n(ms, 4), n(t.skip || 0, 4), n(65536, 4))),
      box('mdia', full('mdhd', 0, n(0, 8), n(t.scale, 4), n(len, 4), n(0x55c4, 2), n(0, 2)), full('hdlr', 0, n(0, 4), text(t === video ? 'vide' : 'soun'), n(0, 12), text('agent-universe\0')),
        box('minf', t === video ? full('vmhd', 1, n(0, 8)) : full('smhd', 0, n(0, 4)), box('dinf', full('dref', 0, n(1, 4), full('url ', 1))),
          box('stbl', full('stsd', 0, n(1, 4), entry), full('stts', 0, n(time.length, 4), time.flatMap(([c, d]) => [...n(c, 4), ...n(d, 4)])),
            ...(reorder ? [full('ctts', 1 << 24, n(shift.length, 4), shift.flatMap(d => [...n(1, 4), ...n(d < 0 ? d + 2 ** 32 : d, 4)]))] : []), ...(t === video ? [full('stss', 0, n(keys.length, 4), keys.flatMap(k => n(k, 4)))] : []),
            full('stsc', 0, n(1, 4), n(1, 4), n(1, 4), n(1, 4)), full('stsz', 0, n(0, 4), n(t.chunks.length, 4), t.chunks.flatMap(c => n(c.data.length, 4))), full('stco', 0, n(t.chunks.length, 4), t.chunks.flatMap(c => n(offset + c.at, 4)))))))
  }
  // One second of picture, then one second of sound, so that a player never has to jump far.
  const order = tracks.flatMap(t => t.chunks.map(c => ({ c, s: Math.floor(c.time / t.scale), t: tracks.indexOf(t) }))).sort((a, b) => a.s - b.s || a.t - b.t || a.c.time - b.c.time)
  let size = 0
  const byTrack = tracks.map(() => [])
  for (const o of order) byTrack[o.t].push(o)
  for (const t of tracks) t.chunks.forEach(c => { c.at = 0 })
  for (const o of order) { o.c.at = size; size += o.c.data.length }
  const head = box('ftyp', text('isom'), n(512, 4), text('isomiso2avc1mp41')), long = Math.max(...tracks.map(t => Math.min(t.seconds ?? Infinity, (t.chunks.reduce((s, c) => s + c.duration, 0) - (t.skip || 0)) / t.scale)))
  const moov = offset => box('moov', full('mvhd', 0, n(0, 8), n(SCALE, 4), n(Math.round(long * SCALE), 4), n(65536, 4), n(256, 2), n(0, 10), unity, n(0, 24), n(tracks.length + 1, 4)), ...tracks.map((t, i) => trak(t, i + 1, offset)))
  const start = head.length + moov(0).length + 8
  return new Blob([head, moov(start), new Uint8Array([...n(size + 8, 4), ...text('mdat')]), ...order.map(o => o.c.data)], { type: 'video/mp4' })
}

const canSave = async (w, h) => { try { return typeof VideoEncoder === 'function' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640033', width: w, height: h, framerate: 30, bitrate: 12e6 })).supported } catch { return false } }
const canSaveSound = async () => { try { return typeof AudioEncoder === 'function' && (await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 256000 })).supported } catch { return false } }

// Draws and encodes every frame. `moments` is how many pictures are mixed into one frame for motion blur.
async function encodePicture({ canvas, draw, seconds, beatAt, fps = 30, bitrate = 12e6, moments = 6, progress }) {
  let failed
  const note = e => { failed = e }, video = { chunks: [], scale: 90000, width: canvas.width, height: canvas.height }
  const ve = new VideoEncoder({ error: note, output(c, meta) {
    const data = new Uint8Array(c.byteLength)
    c.copyTo(data)
    if (meta?.decoderConfig?.description) { const s = meta.decoderConfig.colorSpace || {}; video.config = new Uint8Array(meta.decoderConfig.description.buffer ?? meta.decoderConfig.description, meta.decoderConfig.description.byteOffset ?? 0); video.matrix = s.matrix === 'smpte170m' || s.matrix === 'bt470bg' ? 6 : 1; video.fullRange = !!s.fullRange }
    video.chunks.push({ data, time: Math.round(c.timestamp * fps / 1e6) * 90000 / fps, duration: 90000 / fps, key: c.type === 'key' })
  } })
  ve.configure({ codec: 'avc1.640033', width: canvas.width, height: canvas.height, framerate: fps, bitrate, latencyMode: 'quality', avc: { format: 'avc' } })
  const frames = Math.round(seconds * fps)
  for (let i = 0; i < frames; i++) {
    if (failed) throw failed
    draw(beatAt(i / fps), beatAt((i + .5) / fps) - beatAt(i / fps), moments)
    const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) })
    ve.encode(frame, { keyFrame: i % (fps * 2) === 0 })
    frame.close()
    while (ve.encodeQueueSize > 6) await new Promise(r => setTimeout(r, 2))
    if (i % 5 === 0) { progress?.(i / frames); await new Promise(r => setTimeout(r)) }
  }
  await ve.flush(); ve.close()
  if (failed) throw failed
  return video
}

// An AAC encoder puts some silence in front, and how much depends on the system. A single click shows it.
async function soundDelay(rate, bitrate) {
  const CLICK = 9600, n = 24000, data = new Float32Array(n * 2), chunks = [], out = []
  data[CLICK] = data[n + CLICK] = .9
  let config
  const ae = new AudioEncoder({ error() {}, output(c, meta) { config ||= meta?.decoderConfig; chunks.push(c) } })
  ae.configure({ codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 2, bitrate })
  const a = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: n, numberOfChannels: 2, timestamp: 0, data })
  ae.encode(a); a.close()
  await ae.flush(); ae.close()
  const ad = new AudioDecoder({ error() {}, output(d) { const p = new Float32Array(d.numberOfFrames); d.copyTo(p, { planeIndex: 0, format: 'f32-planar' }); out.push(...p); d.close() } })
  ad.configure(config)
  chunks.forEach(c => ad.decode(c))
  await ad.flush(); ad.close()
  let at = 0
  for (let i = 0; i < out.length; i++) if (Math.abs(out[i]) > Math.abs(out[at])) at = i
  return Math.min(4096, Math.max(0, at - CLICK))
}

async function encodeSound(sound, seconds) {
  let failed
  const rate = sound.sampleRate, total = Math.round(seconds * rate), get = c => sound.getChannelData(Math.min(c, sound.numberOfChannels - 1)), L = get(0), R = get(1), audio = { chunks: [], scale: rate, channels: 2, bitrate: 256000, seconds }
  audio.skip = await soundDelay(rate, audio.bitrate).catch(() => 0)
  const ae = new AudioEncoder({ error: e => { failed = e }, output(c, meta) {
    const data = new Uint8Array(c.byteLength), d = meta?.decoderConfig?.description
    c.copyTo(data)
    if (d) audio.config = new Uint8Array(d.buffer ?? d, d.byteOffset ?? 0, d.byteLength)
    audio.chunks.push({ data, time: audio.chunks.length * 1024, duration: 1024 })
  } })
  ae.configure({ codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 2, bitrate: audio.bitrate })
  for (let at = 0; at < total; at += 9600) {
    const k = Math.min(9600, total - at), d = new Float32Array(k * 2)
    d.set(L.subarray(at, at + k)); d.set(R.subarray(at, at + k), k)
    const a = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round(at / rate * 1e6), data: d })
    ae.encode(a); a.close()
  }
  await ae.flush(); ae.close()
  if (failed) throw failed
  return audio
}
export { makeMp4, encodePicture, encodeSound, canSave, canSaveSound }
