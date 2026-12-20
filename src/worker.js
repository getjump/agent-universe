import { parentPort, workerData } from 'node:worker_threads'
import { makeCtx } from './ctx.js'
import { adapters } from './adapters/index.js'

const ctx = makeCtx(workerData), by = new Map(adapters.map(a => [a.id, a]))
parentPort.on('message', ({ id, path }) => {
  const seen = []
  let error
  try { for (const e of by.get(id).read(path, ctx)) if (e.key && e.ts && e.ts > 1.5e9) seen.push(e) } catch (x) { error = String(x.message || x).split('\n')[0] }
  parentPort.postMessage({ id, path, events: seen, error })
})
