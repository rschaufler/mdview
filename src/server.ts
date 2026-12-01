import { watch } from 'node:fs'
import { readdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, sep } from 'node:path'
import { renderDirectoryPage, renderPage } from './render.ts'
import type { DirectoryEntry } from './render.ts'

const EVENTS = '/__mdview/events'
const MARKDOWN = new Set(['.md', '.markdown'])
const INDEX_FILES = ['README.md', 'readme.md', 'index.md']
const NO_STORE = { 'cache-control': 'no-store' }

/** Serves the files below `root` on 127.0.0.1 and renders Markdown files on request. */
export async function serve(root: string, port = 0): Promise<Bun.Server<undefined>> {
  const top = await realpath(root)
  return Bun.serve({
    hostname: '127.0.0.1',
    port,
    fetch: (request, server) => {
      // Another site in the browser can point its own host name at 127.0.0.1 (DNS rebinding).
      const host = request.headers.get('host')
      if (host !== `127.0.0.1:${server.port}` && host !== `localhost:${server.port}`) {
        return new Response('Forbidden', { status: 403 })
      }
      return respond(request, server, top)
    },
  })
}

async function respond(
  request: Request,
  server: Bun.Server<undefined>,
  top: string,
): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname === EVENTS) {
    const file = await inside(top, `/${url.searchParams.get('file') ?? ''}`)
    if (file === undefined) return notFound()
    server.timeout(request, 0)
    return events(file, request.signal)
  }

  const path = await inside(top, url.pathname)
  if (path === undefined) return notFound()
  if ((await stat(path)).isDirectory()) {
    // Relative links resolve against the folder only with a trailing slash.
    if (!url.pathname.endsWith('/')) return Response.redirect(`${url.pathname}/`, 301)
    const [index, entries] = await Promise.all([indexFile(top, path), listDirectory(top, path)])
    const pathname = decodeURIComponent(url.pathname)
    if (index === undefined) return htmlResponse(renderDirectoryPage(pathname, entries))
    return htmlResponse(
      renderDirectoryPage(pathname, entries, {
        markdown: await Bun.file(index).text(),
        sourcePath: index,
        events: fileEventsUrl(top, index),
      }),
    )
  }

  if (!MARKDOWN.has(extname(path).toLowerCase()))
    return new Response(Bun.file(path), { headers: NO_STORE })
  const page = renderPage(await Bun.file(path).text(), path, { events: fileEventsUrl(top, path) })
  return htmlResponse(page)
}

function fileEventsUrl(top: string, path: string): string {
  return `${EVENTS}?file=${encodeURIComponent(relative(top, path).split(sep).join('/'))}`
}

function htmlResponse(page: string): Response {
  return new Response(page, {
    headers: { ...NO_STORE, 'content-type': 'text/html; charset=utf-8' },
  })
}

/** Resolves a URL path below `top`, following symlinks. Returns undefined for missing or outside paths. */
async function inside(top: string, urlPath: string): Promise<string | undefined> {
  try {
    return await resolveInside(top, join(top, decodeURIComponent(urlPath)))
  } catch {
    return undefined
  }
}

async function resolveInside(top: string, candidate: string): Promise<string | undefined> {
  let path: string
  try {
    path = await realpath(candidate)
  } catch {
    return undefined
  }
  return path === top || path.startsWith(top + sep) ? path : undefined
}

async function indexFile(top: string, dir: string): Promise<string | undefined> {
  for (const name of INDEX_FILES) {
    const path = join(dir, name)
    // oxlint-disable-next-line no-await-in-loop -- the first existing name wins
    const resolved = await resolveInside(top, path)
    // oxlint-disable-next-line no-await-in-loop -- the first existing name wins
    if (resolved !== undefined && (await Bun.file(resolved).exists())) return path
  }
  return undefined
}

async function listDirectory(top: string, dir: string): Promise<DirectoryEntry[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const links = await Promise.all(
    entries.map(async (entry) => {
      const target = entry.isSymbolicLink()
        ? await resolveInside(top, join(dir, entry.name))
        : undefined
      const info = target === undefined ? entry : await stat(target, { throwIfNoEntry: false })
      const directory = info?.isDirectory() ?? false
      const markdown =
        info?.isFile() === true && MARKDOWN.has(extname(target ?? entry.name).toLowerCase())
      if (!directory && !markdown) return null
      return { name: entry.name, directory }
    }),
  )
  return links
    .filter((entry) => entry !== null)
    .toSorted((a, b) => {
      if (a.directory === b.directory) return a.name.localeCompare(b.name)
      return a.directory ? -1 : 1
    })
}

function notFound(): Response {
  return new Response('Not found', { status: 404 })
}

/** Sends a `change` event whenever `file` changes, until the page closes. */
function events(file: string, signal: AbortSignal): Response {
  const encoder = new TextEncoder()
  const name = basename(file)
  let timer: ReturnType<typeof setTimeout> | undefined
  // Editors often save by replacing the file, so the watch is on its folder.
  const watcher = watch(dirname(file))
  const close = (): void => {
    clearTimeout(timer)
    watcher.close()
  }
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(': connected\n\n'))
      watcher.on('change', (_event, changed) => {
        if (changed !== name) return
        // One save can raise several events.
        clearTimeout(timer)
        timer = setTimeout(() => {
          controller.enqueue(encoder.encode('event: change\ndata: \n\n'))
        }, 50)
      })
      signal.addEventListener('abort', () => {
        close()
        controller.close()
      })
    },
    cancel: close,
  })
  return new Response(stream, { headers: { ...NO_STORE, 'content-type': 'text/event-stream' } })
}
