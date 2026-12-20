import { spawn } from 'node:child_process'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { hostname } from 'node:os'
import { extname, join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const wsl = () => { try { return /microsoft/i.test(readFileSync('/proc/version', 'utf8')) } catch { return false } }
export const link = file => pathToFileURL(file).href

// Returns false when there is no screen here, for example over SSH.
export async function openInBrowser(target) {
  if (process.env.SSH_CONNECTION || process.env.CI) return false
  const [cmd, args] = process.platform === 'darwin' ? ['open', [target]] : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', target]]
    : wsl() ? ['wslview', [target]] : process.env.DISPLAY || process.env.WAYLAND_DISPLAY ? ['xdg-open', [target]] : []
  if (!cmd) return false
  return new Promise(done => {
    const p = spawn(cmd, args, { stdio: 'ignore', detached: true })
    p.on('error', () => done(false))
    p.on('spawn', () => { p.unref(); done(true) })
  })
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' }
// A site on the internet can point its own name at 127.0.0.1 and read the page through the visitor's browser.
// So only addresses and names of this computer are answered.
function ownHost(header, host) {
  let name
  try { name = new URL('http://' + header).hostname.replace(/^\[|\]$/g, '') } catch { return false }
  const mine = hostname().toLowerCase().replace(/\.local$/, '')
  return isIP(name) > 0 || ['localhost', mine, mine + '.local', host.toLowerCase()].includes(name)
}

export function serve(dir, { port = 4747, host = '127.0.0.1' } = {}) {
  const root = normalize(dir)
  const server = createServer((req, res) => {
    if (!ownHost(req.headers.host, host)) { res.writeHead(403).end(); return }
    let path
    try { path = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname))) } catch { res.writeHead(400).end(); return }
    if (path !== root && !path.startsWith(root.endsWith(sep) ? root : root + sep)) { res.writeHead(403).end(); return }
    if (existsSync(path) && statSync(path).isDirectory()) path = join(path, 'index.html')
    if (!existsSync(path)) { res.writeHead(404).end('Not found'); return }
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' })
    createReadStream(path).pipe(res)
  })
  return new Promise((ok, fail) => {
    const listen = (p, tries) => {
      server.once('error', e => e.code === 'EADDRINUSE' && tries ? listen(p + 1, tries - 1) : fail(e))
      server.listen(p, host, () => ok({ server, url: `http://${host === '0.0.0.0' ? 'localhost' : host}:${server.address().port}/` }))
    }
    listen(port, port ? 10 : 0)
  })
}
