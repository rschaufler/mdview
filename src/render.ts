import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import githubCss from './vendor/github-markdown.css' with { type: 'text' }

const HLJS = 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.11.1'
const MERMAID = 'https://cdn.jsdelivr.net/npm/mermaid@11.17.2/dist/mermaid.esm.min.mjs'

const PAGE_CSS = `
:root { --page-bg: #fff; }
@media (prefers-color-scheme: dark) { :root { --page-bg: #0d1117; } }
html { background: var(--page-bg); }
body { margin: 0; }
.markdown-body img, .markdown-body .mermaid > svg { cursor: zoom-in; }
.markdown-body a img { cursor: pointer; }
#lightbox { box-sizing: border-box; width: 100vw; height: 100vh; max-width: none; max-height: none; margin: 0; padding: 2vmin; border: 0; outline: none; background: var(--page-bg); cursor: zoom-out; }
#lightbox > * { display: block; width: 100%; height: 100%; max-width: none !important; object-fit: contain; }
.markdown-body { box-sizing: border-box; max-width: 980px; margin: 0 auto; padding: 45px; }
@media (max-width: 767px) { .markdown-body { padding: 16px; } }
.markdown-body pre code.hljs { padding: 0; background: transparent; }
.markdown-body .mermaid { margin-bottom: 16px; text-align: center; }
`

const DIRECTORY_MENU_CSS = `
.markdown-body.directory-toggle, .markdown-body.directory-menu {
  position: fixed;
  inset: 16px auto auto 16px;
  margin: 0;
  border: 1px solid var(--borderColor-default);
  box-shadow: 0 4px 16px #0003;
}
.markdown-body.directory-toggle {
  z-index: 1;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border-radius: 50%;
  cursor: pointer;
}
.directory-toggle:hover { background-color: var(--bgColor-muted); }
.directory-icon {
  position: relative;
  width: 20px;
  height: 14px;
  margin-top: 3px;
  border: 2px solid currentColor;
  border-radius: 3px;
}
.directory-icon::before {
  content: '';
  position: absolute;
  inset: -6px auto auto -2px;
  width: 9px;
  height: 5px;
  border: 2px solid currentColor;
  border-bottom: 0;
  border-radius: 3px 3px 0 0;
}
.markdown-body.directory-menu {
  top: 68px;
  width: min(320px, calc(100vw - 32px));
  max-height: min(60vh, calc(100vh - 84px));
  overflow: auto;
  padding: 16px;
  border-radius: 8px;
  overflow-wrap: anywhere;
}
.directory-menu h2 { font-size: 1.125rem; }
@media (max-width: 1040px) {
  .directory-controls {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: 16px 16px 8px;
    background: var(--page-bg);
  }
  .markdown-body.directory-toggle { position: static; }
  .directory-controls + .markdown-body { padding-top: 16px; }
}
`

const HLJS_HEAD = `
<link rel="stylesheet" href="${HLJS}/styles/github.min.css" media="(prefers-color-scheme: light)">
<link rel="stylesheet" href="${HLJS}/styles/github-dark.min.css" media="(prefers-color-scheme: dark)">`

const HLJS_BODY = `
<script src="${HLJS}/highlight.min.js"></script>
<script>
document.querySelectorAll("pre code:not(.language-mermaid)").forEach((el) => hljs.highlightElement(el));
</script>`

const MERMAID_BODY = `
<script type="module">
import mermaid from "${MERMAID}";
for (const code of document.querySelectorAll("pre > code.language-mermaid")) {
  const div = document.createElement("div");
  div.className = "mermaid";
  div.textContent = code.textContent;
  code.parentElement.replaceWith(div);
}
const dark = matchMedia("(prefers-color-scheme: dark)").matches;
mermaid.initialize({ startOnLoad: false, theme: dark ? "dark" : "default" });
await mermaid.run();
</script>`

const LIGHTBOX_BODY = `
<dialog id="lightbox"></dialog>
<script>
const lightbox = document.getElementById("lightbox");
document.addEventListener("click", (event) => {
  const figure = event.target.closest(".markdown-body img, .markdown-body .mermaid > svg");
  if (!figure || figure.closest("a")) return;
  lightbox.replaceChildren(figure.cloneNode(true));
  lightbox.showModal();
});
lightbox.addEventListener("click", () => lightbox.close());
</script>`

export interface RenderOptions {
  /** Server mode: keep relative paths and reload the page on each event from this URL. */
  readonly events?: string
}

/** Renders a Markdown file as a standalone HTML page that can live anywhere on disk. */
export function renderPage(
  markdown: string,
  sourcePath: string,
  options: RenderOptions = {},
): string {
  const html = renderMarkdown(markdown)
  const body = options.events === undefined ? rebaseAll(html, pathToFileURL(sourcePath)) : html
  return page(body, basename(sourcePath), options.events)
}

export interface DirectoryEntry {
  readonly name: string
  readonly directory: boolean
}

interface DirectoryIndex {
  readonly markdown: string
  readonly sourcePath: string
  readonly events: string
}

export function renderDirectoryPage(
  pathname: string,
  entries: readonly DirectoryEntry[],
  index?: DirectoryIndex,
): string {
  const title = `Contents of ${pathname}`
  const heading = Bun.escapeHTML(title)
  const contents = directoryLinks(pathname, entries)
  if (index === undefined) return page(`<h1>${heading}</h1>\n${contents}`, title)

  const menu = `<div class="directory-controls">
<button type="button" class="markdown-body directory-toggle" popovertarget="mdview:directory-menu" aria-label="Browse folder" title="Browse folder">
  <span class="directory-icon" aria-hidden="true"></span>
</button>
<nav class="markdown-body directory-menu" id="mdview:directory-menu" popover aria-labelledby="mdview:directory-heading">
<h2 id="mdview:directory-heading">${heading}</h2>
${contents}
</nav>
</div>`
  return page(renderMarkdown(index.markdown), basename(index.sourcePath), index.events, menu)
}

function directoryLinks(pathname: string, entries: readonly DirectoryEntry[]): string {
  const parent = pathname === '/' ? '' : '<p><a href="../">Parent folder</a></p>\n'
  const links = entries.map(({ name, directory }) => {
    const suffix = directory ? '/' : ''
    return `<li><a href="./${encodeURIComponent(name)}${suffix}">${Bun.escapeHTML(name)}${suffix}</a></li>`
  })
  const contents =
    links.length === 0
      ? '<p>No subfolders or Markdown files.</p>'
      : `<ul>\n${links.join('\n')}\n</ul>`
  return `${parent}${contents}`
}

function page(body: string, title: string, events?: string, directoryMenu = ''): string {
  const hasCode = body.includes('<pre><code')
  const hasMermaid = body.includes('class="language-mermaid"')
  const hasFigures = hasMermaid || body.includes('<img')

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${Bun.escapeHTML(title)}</title>
<style>${githubCss}${PAGE_CSS}${directoryMenu === '' ? '' : DIRECTORY_MENU_CSS}</style>${hasCode ? HLJS_HEAD : ''}
</head>
<body>${directoryMenu}
<article class="markdown-body">
${body}
</article>${hasCode ? HLJS_BODY : ''}${hasMermaid ? MERMAID_BODY : ''}${hasFigures ? LIGHTBOX_BODY : ''}${events === undefined ? '' : reloadScript(events)}
</body>
</html>
`
}

function reloadScript(events: string): string {
  // `<` is escaped so that the URL cannot close the script element.
  const url = JSON.stringify(events).replaceAll('<', String.raw`<`)
  return `
<script>
new EventSource(${url}).addEventListener("change", () => location.reload());
</script>`
}

function renderMarkdown(markdown: string): string {
  return Bun.markdown.html(fenceFrontmatter(markdown), {
    headings: { ids: true },
    autolinks: true,
    tagFilter: true,
  })
}

function rebaseAll(html: string, base: URL): string {
  return new HTMLRewriter()
    .on('img[src], source[src], video[src], audio[src]', {
      element: (el) => {
        rebase(el, 'src', base)
      },
    })
    .on('a[href]', {
      element: (el) => {
        rebase(el, 'href', base)
      },
    })
    .transform(html)
}

// CommonMark reads frontmatter as a thematic break plus a setext heading.
function fenceFrontmatter(markdown: string): string {
  return markdown.replace(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u, '````yaml\n$1\n````\n')
}

// The page is written to /tmp, so relative links must point back to the source directory.
function rebase(el: HTMLRewriterTypes.Element, attr: string, base: URL): void {
  const value = el.getAttribute(attr)
  if (value === null || value === '' || value.startsWith('#')) return
  el.setAttribute(attr, new URL(value, base).href)
}
