import { readdirSync } from 'node:fs'

const files = readdirSync(new URL('.', import.meta.url)).filter(f => f.endsWith('.js') && f !== 'index.js').sort()
export const adapters = (await Promise.all(files.map(f => import('./' + f)))).flatMap(m => m.default)
export const nameOf = id => adapters.find(a => a.id === id)?.name || id
