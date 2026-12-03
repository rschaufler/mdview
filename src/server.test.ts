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
  await mkdir(join(root, 'docs', 'z folder'), { recursive: true })
  await mkdir(join(root, 'docs', 'a folder'))
  await writeFile(
    join(root, 'README.md'),
    '# Home\n\n[Docs](docs) [Guide](docs/guide.md) ![logo](logo.svg)\n',
  )
  await writeFile(join(root, 'index.md'), '# Lower priority\n')
  await writeFile(join(root, 'docs', 'guide.md'), '# Guide\n\n[Home](../README.md)\n')
  await writeFile(join(root, 'docs', 'A & [draft] #1.MARKDOWN'), '# Draft\n')
  await writeFile(join(root, 'docs', 'notes.txt'), 'Notes\n')
  await writeFile(
    join(root, 'docs', 'z folder', 'index.md'),
    '# Folder index\n\n[Guide](../guide.md)\n',
  )
  await writeFile(join(root, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  await writeFile(join(dir, 'secret.md'), '# Secret\n')
  await symlink(join(dir, 'secret.md'), join(root, 'leak.md'))
  await symlink(join(dir, 'secret.md'), join(root, 'docs', 'README.md'))
  await symlink(join(dir, 'secret.md'), join(root, 'docs', 'outside.md'))
  await symlink(join(root, 'docs', 'z folder'), join(root, 'docs', 'linked folder'))
  await symlink(root, join(root, 'docs', 'up'))
  await writeFile(join(root, 'docs', 'z folder', '100% #.md'), '# Percent\n')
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
    expect(html).toContain('href="/docs/guide.md" aria-current="page"')
    expect(html).toContain('value="/docs/" aria-label="Toggle docs" aria-expanded="true"')
    expect(html).not.toContain('100%25')
  })

  test('sends other files as they are', async () => {
    const response = await get('/logo.svg')
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('<svg')
  })

  test('renders folder indexes with the same project tree as direct file links', async () => {
    const home = await (await get('/')).text()
    const [controls, article] = home.split('<article class="markdown-body">')
    expect(article).toContain('Home</h1>')
    expect(article).toContain('href="docs"')
    expect(article).not.toContain('href="./index.md"')
    expect(controls).toContain('aria-label="File tree"')
    expect(controls).toContain('href="/" aria-current="page"')
    expect(controls).toContain('href="/index.md"')
    expect(home).toContain('new EventSource("/__mdview/events?file=README.md")')

    const index = await (await get('/docs/z%20folder/')).text()
    expect(index).toContain('Folder index</h1>')
    expect(index).toContain('href="../guide.md"')
    expect(index).toContain('href="/docs/z%20folder/" aria-current="page"')
    expect(index).toContain('href="/docs/z%20folder/100%25%20%23.md"')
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

describe('directory contents', () => {
  test('lists subfolders and Markdown files when a folder has no usable index', async () => {
    const redirect = await get('/docs')
    expect(redirect.status).toBe(301)
    expect(redirect.headers.get('location')).toBe('/docs/')

    const response = await get('/docs/')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    const html = await response.text()
    expect(html).toContain('<h1>Contents of /docs/</h1>')
    expect(
      Array.from(
        (html.split('<article class="markdown-body">')[1] ?? '').matchAll(/href="([^"]+)"/gu),
        (match) => match[1],
      ),
    ).toEqual([
      '../',
      './a%20folder/',
      './linked%20folder/',
      './up/',
      './z%20folder/',
      './A%20%26%20%5Bdraft%5D%20%231.MARKDOWN',
      './guide.md',
    ])
    expect(html).toContain('A &amp; [draft] #1.MARKDOWN</a>')

    const draft = await get('/docs/A%20%26%20%5Bdraft%5D%20%231.MARKDOWN')
    expect(await draft.text()).toContain('Draft</h1>')
    const linked = await get('/docs/linked%20folder/')
    expect(await linked.text()).toContain('Folder index</h1>')
  })

  test('shows an empty state and keeps the parent link inside the served root', async () => {
    const response = await get('/docs/a%20folder/')
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain('No subfolders or Markdown files.')
    expect(html).toContain('href="../"')

    const emptyRoot = await serve(join(dir, 'root', 'docs', 'a folder'))
    try {
      const root = await fetch(emptyRoot.url)
      expect(root.status).toBe(200)
      expect(await root.text()).not.toContain('href="../"')
    } finally {
      await emptyRoot.stop(true)
    }
  })
})

describe('tree branches', () => {
  test('loads only immediate children through the visible folder alias', async () => {
    const rows = await (await get('/__mdview/tree?dir=/docs/')).text()
    expect(rows).toContain('value="/docs/linked%20folder/"')
    expect(rows).toContain('href="/docs/up/"')
    expect(rows).not.toContain('value="/docs/up/"')
    expect(rows).not.toContain('outside.md')
    expect(rows).not.toContain('100%25')
    const alias = await (await get('/__mdview/tree?dir=/docs/linked%20folder/')).text()
    expect(alias).toContain('href="/docs/linked%20folder/100%25%20%23.md"')
    const direct = await get('/docs/linked%20folder/100%25%20%23.md')
    expect(await direct.text()).toContain(
      'href="/docs/linked%20folder/100%25%20%23.md" aria-current="page"',
    )
    const cycle = await get('/docs/up/docs/guide.md')
    expect(cycle.headers.get('location')).toBe('/docs/guide.md')
  })

  test('validates the folder and host before returning tree rows', async () => {
    const folders = ['/docs/outside.md', '/docs/guide.md', '/missing', '/..', '/docs/up/']
    const responses = await Promise.all(
      folders.map((folder) => get('/__mdview/tree?dir=' + encodeURIComponent(folder))),
    )
    for (const response of responses) expect(response.status).toBe(404)
    expect((await get('/__mdview/tree?dir=/', 'example.com')).status).toBe(403)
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
