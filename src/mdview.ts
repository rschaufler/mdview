#!/usr/bin/env bun
import { mkdir } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'
import { renderPage } from './render.ts'
import { serve } from './server.ts'

const OUT_DIR = '/tmp/mdview'
const USAGE = 'usage: mdview [--no-open] <file.md>...\n       mdview serve [dir]'

const args = Bun.argv.slice(2)
if (args.includes('-h') || args.includes('--help')) {
  console.log(USAGE)
  process.exit(0)
}
if (args[0] === 'serve') {
  await startServer(args[1] ?? '.')
} else {
  await renderFiles(args)
}

async function startServer(dir: string): Promise<void> {
  const server = await serve(resolve(dir)).catch((error: unknown) => {
    console.error(`mdview: ${dir}: ${String(error)}`)
    process.exit(1)
  })
  // The first output line is the URL. Editors read it to open pages.
  console.log(server.url.href)
  // A parent process that closes stdin (for example Neovim on exit) stops the server.
  if (!process.stdin.isTTY) {
    process.stdin.on('close', () => process.exit(0))
    process.stdin.resume()
  }
}

async function renderFiles(argv: string[]): Promise<void> {
  const open = !argv.includes('--no-open')
  const files = argv.filter((arg) => arg !== '--no-open')
  if (files.length === 0) {
    console.error(USAGE)
    process.exit(1)
  }

  await mkdir(OUT_DIR, { recursive: true })
  for (const out of await Promise.all(files.map((file) => renderFile(file)))) {
    if (out === undefined) continue
    console.log(out)
    if (open) Bun.spawn([process.platform === 'darwin' ? 'open' : 'xdg-open', out])
  }
}

async function renderFile(file: string): Promise<string | undefined> {
  const path = resolve(file)
  const source = Bun.file(path)
  if (!(await source.exists())) {
    console.error(`mdview: ${file}: no such file`)
    process.exitCode = 1
    return undefined
  }

  // Stable name per source path: re-running overwrites, so a browser reload shows the new version.
  const hash = Bun.hash(path).toString(16).slice(0, 8)
  const out = `${OUT_DIR}/${basename(path, extname(path))}-${hash}.html`
  await Bun.write(out, renderPage(await source.text(), path))
  return out
}
