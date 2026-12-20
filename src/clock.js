import { basename } from 'node:path'

// Logs are in UTC. Codex file names carry both local time and a UUIDv7 with UTC milliseconds,
// so for people who travel they give the real offset of each day. Other days use the system time zone.
export function makeClock(codexFiles = []) {
  const votes = new Map()
  for (const f of codexFiles) {
    const m = /rollout-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-([0-9a-f]{8})-([0-9a-f]{4})/.exec(basename(f))
    if (!m) continue
    const h = (Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) - parseInt(m[5] + m[6], 16)) / 36e5, q = Math.round(h * 4) / 4
    if (Math.abs(h - q) > 0.05 || q < -12 || q > 14) continue
    const day = votes.get(m[1]) || votes.set(m[1], new Map()).get(m[1])
    day.set(q, (day.get(q) || 0) + 1)
  }
  const known = [...votes].map(([d, v]) => [d, [...v].sort((a, b) => b[1] - a[1])[0][0]]).sort((a, b) => a[0] < b[0] ? -1 : 1)
  const system = ts => -new Date(ts * 1000).getTimezoneOffset() / 60
  let cached, value
  const offset = ts => {
    if (!known.length) return system(ts)
    const d = new Date(ts * 1000).toISOString().slice(0, 10)
    if (d === cached) return value
    let i = known.length - 1
    while (i > 0 && known[i][0] > d) i--
    cached = d
    return value = known[i][1]
  }
  return {
    offsets: known.length ? [...new Set(known.map(k => k[1]))] : [],
    local(ts) {
      const t = new Date((ts + offset(ts) * 3600) * 1000)
      return { day: t.toISOString().slice(0, 10), hour: t.getUTCHours() + t.getUTCMinutes() / 60, wd: t.getUTCDay(), year: t.getUTCFullYear(), month: t.getUTCMonth() }
    },
  }
}
