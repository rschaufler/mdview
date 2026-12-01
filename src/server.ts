import { watch } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, sep } from 'node:path'
import { renderPage } from './render.ts'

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

  let path = await inside(top, url.pathname)
  if (path === undefined) return notFound()
  if ((await stat(path)).isDirectory()) {
    // Relative links in an index page resolve against the folder only with a trailing slash.
    if (!url.pathname.endsWith('/')) return Response.redirect(`${url.pathname}/`, 301)
    path = await indexFile(path)
    if (path === undefined) return notFound()
  }

  if (!MARKDOWN.has(extname(path).toLowerCase()))
    return new Response(Bun.file(path), { headers: NO_STORE })
  const stream = `${EVENTS}?file=${encodeURIComponent(relative(top, path).split(sep).join('/'))}`
  const page = renderPage(await Bun.file(path).text(), path, { events: stream })
  return new Response(page, {
    headers: { ...NO_STORE, 'content-type': 'text/html; charset=utf-8' },
  })
}

/** Resolves a URL path below `top`, following symlinks. Returns undefined for missing or outside paths. */
async function inside(top: string, urlPath: string): Promise<string | undefined> {
  let decoded: string
  try {
    decoded = decodeURIComponent(urlPath)
  } catch {
    return undefined
  }
  let path: string
  try {
    path = await realpath(join(top, decoded))
  } catch {
    return undefined
  }
  return path === top || path.startsWith(top + sep) ? path : undefined
}

async function indexFile(dir: string): Promise<string | undefined> {
  for (const name of INDEX_FILES) {
    const path = join(dir, name)
    // oxlint-disable-next-line no-await-in-loop -- the first existing name wins
    if (await Bun.file(path).exists()) return path
  }
  return undefined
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
