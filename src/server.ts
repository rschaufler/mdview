import { watch } from 'node:fs'
import { readdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, sep } from 'node:path'
import { renderDirectoryPage, renderPage } from './render.ts'
import { sidebar, treeRows } from './tree.ts'
import type { DirectoryEntry } from './tree.ts'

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
  if (url.pathname === '/__mdview/sidebar.js') {
    return new Response(Bun.file(new URL('./sidebar.js', import.meta.url)), { headers: NO_STORE })
  }
  if (url.pathname === EVENTS) {
    const file = await resolveInside(top, join(top, url.searchParams.get('file') ?? ''))
    if (file === undefined || !(await Bun.file(file).exists())) return notFound()
    server.timeout(request, 0)
    return events(file, request.signal)
  }

  const fragment = url.pathname === '/__mdview/tree'
  const pathname = fragment ? url.searchParams.get('dir') : decodePath(url.pathname)
  if (pathname?.startsWith('/') !== true) return notFound()
  const names = pathname.split('/').filter(Boolean)
  if (names.some((name) => name === '.' || name === '..')) return notFound()
  const path = await resolveInside(top, join(top, ...names))
  if (path === undefined) return notFound()
  const directory = (await stat(path, { throwIfNoEntry: false }))?.isDirectory()
  if (directory === undefined || (fragment && !directory)) return notFound()
  if (!directory && !MARKDOWN.has(extname(path).toLowerCase())) {
    return new Response(Bun.file(path), { headers: NO_STORE })
  }
  const href =
    '/' +
    names.map((name) => encodeURIComponent(name)).join('/') +
    (directory && names.length > 0 ? '/' : '')
  if (directory && !fragment && !url.pathname.endsWith('/')) {
    return Response.redirect(href + url.search, 301)
  }

  const folders = await folderTrail(top, names, directory, fragment, url.search)
  if (folders instanceof Response) return folders
  return renderServedPath(top, path, href, directory, folders, fragment)
}

interface Folder {
  readonly href: string
  readonly path: string
}

async function folderTrail(
  top: string,
  names: string[],
  directory: boolean,
  fragment: boolean,
  search: string,
): Promise<Folder[] | Response> {
  let parent = { href: '/', path: top }
  const folders = [parent]
  for (const [i, name] of (directory ? names : names.slice(0, -1)).entries()) {
    // oxlint-disable-next-line no-await-in-loop -- resolve aliases one level at a time
    const resolved = await resolveInside(top, join(parent.path, name))
    if (resolved === undefined) return notFound()
    const ancestor = folders.find((folder) => folder.path === resolved)
    if (ancestor) {
      if (fragment) return notFound()
      const rest = names
        .slice(i + 1)
        .map((part) => encodeURIComponent(part))
        .join('/')
      return Response.redirect(ancestor.href + rest + (directory && rest ? '/' : '') + search, 302)
    }
    parent = { href: parent.href + encodeURIComponent(name) + '/', path: resolved }
    folders.push(parent)
  }

  return folders
}

async function renderServedPath(
  top: string,
  path: string,
  href: string,
  directory: boolean,
  folders: Folder[],
  fragment: boolean,
): Promise<Response> {
  if (fragment) {
    const entries = await listDirectory(
      top,
      path,
      folders.map((folder) => folder.path),
    )
    return htmlResponse(treeRows({ href, entries }))
  }
  const [branches, source] = await Promise.all([
    Promise.all(
      folders.map(async (folder, i) => ({
        href: folder.href,
        entries: await listDirectory(
          top,
          folder.path,
          folders.slice(0, i + 1).map((part) => part.path),
        ),
      })),
    ),
    directory ? indexFile(top, path) : path,
  ])
  const [root, ...descendants] = branches
  if (!root) return notFound()
  const navigation = sidebar(basename(top) || '/', href, root, descendants)
  if (source === undefined) {
    const entries = branches.at(-1)?.entries ?? []
    return htmlResponse(renderDirectoryPage(decodeURIComponent(href), entries, navigation))
  }
  return htmlResponse(
    renderPage(await Bun.file(source).text(), source, {
      events: fileEventsUrl(top, source),
      sidebar: navigation,
    }),
  )
}

function decodePath(pathname: string): string | undefined {
  try {
    return decodeURIComponent(pathname)
  } catch {
    return undefined
  }
}

function fileEventsUrl(top: string, path: string): string {
  return `${EVENTS}?file=${encodeURIComponent(relative(top, path).split(sep).join('/'))}`
}

function htmlResponse(page: string): Response {
  return new Response(page, {
    headers: { ...NO_STORE, 'content-type': 'text/html; charset=utf-8' },
  })
}

async function resolveInside(top: string, candidate: string): Promise<string | undefined> {
  let path: string
  try {
    path = await realpath(candidate)
  } catch {
    return undefined
  }
  return path === top || path.startsWith(top.endsWith(sep) ? top : top + sep) ? path : undefined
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

async function listDirectory(
  top: string,
  dir: string,
  ancestors: readonly string[],
): Promise<DirectoryEntry[]> {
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
      return {
        name: entry.name,
        directory,
        expandable: directory && (target === undefined || !ancestors.includes(target)),
      }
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
