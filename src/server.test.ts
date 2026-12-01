import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serve } from './server.ts'

let dir: string
let server: Awaited<ReturnType<typeof serve>>

beforeAll(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'mdview-')))
  const root = join(dir, 'root')
  await mkdir(join(root, 'docs'), { recursive: true })
  await writeFile(join(root, 'README.md'), '# Home\n\n[Guide](docs/guide.md) ![logo](logo.svg)\n')
  await writeFile(join(root, 'docs', 'guide.md'), '# Guide\n\n[Home](../README.md)\n')
  await writeFile(join(root, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  await writeFile(join(dir, 'secret.md'), '# Secret\n')
  await symlink(join(dir, 'secret.md'), join(root, 'leak.md'))
  server = await serve(root)
})

afterAll(async () => {
  await server.stop(true)
  await rm(dir, { recursive: true, force: true })
})

function get(path: string, host = `127.0.0.1:${server.port}`): Promise<Response> {
  return fetch(new URL(path, server.url), { headers: { host }, redirect: 'manual' })
}

describe('serve', () => {
  test('renders Markdown and keeps relative links', async () => {
    const response = await get('/docs/guide.md')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    const html = await response.text()
    expect(html).toContain('Guide</h1>')
    expect(html).toContain('href="../README.md"')
    expect(html).toContain('new EventSource("/__mdview/events?file=docs%2Fguide.md")')
  })

  test('sends other files as they are', async () => {
    const response = await get('/logo.svg')
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('<svg')
  })

  test('shows the README of a folder and adds the trailing slash first', async () => {
    const redirect = await get('/docs')
    expect(redirect.status).toBe(301)
    expect(redirect.headers.get('location')).toBe('/docs/')
    const response = await get('/')
    expect(await response.text()).toContain('Home</h1>')
  })

  test('refuses files outside the root, also through symlinks', async () => {
    expect((await get('/%2e%2e/secret.md')).status).toBe(404)
    expect((await get('/leak.md')).status).toBe(404)
    expect((await get('/missing.md')).status).toBe(404)
  })

  test('refuses requests for another host name', async () => {
    expect((await get('/README.md', 'example.com')).status).toBe(403)
    expect((await get('/README.md', `localhost:${server.port}`)).status).toBe(200)
  })
})

describe('serve events', () => {
  test('sends a change event when the file is saved', async () => {
    const controller = new AbortController()
    const response = await fetch(new URL('/__mdview/events?file=docs%2Fguide.md', server.url), {
      signal: controller.signal,
    })
    expect(response.headers.get('content-type')).toBe('text/event-stream')
    if (response.body === null) throw new Error('no event stream')
    const reader = response.body.getReader()
    expect(await readText(reader)).toContain(': connected')

    await writeFile(join(dir, 'root', 'docs', 'guide.md'), '# Guide, changed\n')
    const next = await Promise.race([readText(reader), Bun.sleep(3000).then(() => 'timeout')])
    controller.abort()
    expect(next).toContain('event: change')
  })
})

async function readText(reader: { read: () => Promise<{ value?: unknown }> }): Promise<string> {
  const { value } = await reader.read()
  return value instanceof Uint8Array ? new TextDecoder().decode(value) : ''
}
