#!/usr/bin/env node
const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 15)) {
  console.error(`agent-universe needs Node.js 22.15 or newer. This is ${process.version}.`)
  process.exit(1)
}
const { main } = await import('../src/cli.js')
await main(process.argv.slice(2))
