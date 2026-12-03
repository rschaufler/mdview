export interface DirectoryEntry {
  readonly name: string
  readonly directory: boolean
  readonly expandable: boolean
}

interface Branch {
  readonly href: string
  readonly entries: readonly DirectoryEntry[]
}

export function childHref(folder: string, entry: DirectoryEntry): string {
  return folder + encodeURIComponent(entry.name) + (entry.directory ? '/' : '')
}

function icon(name: 'folder' | 'file' | 'chevron'): string {
  return `<svg class="tree-icon" aria-hidden="true"><use href="#mdview-${name}"/></svg>`
}

const symbols = `<svg width="0" height="0" aria-hidden="true" class="tree-symbols" xmlns="http://www.w3.org/2000/svg">
<symbol id="mdview-folder" viewBox="0 0 16 16"><path d="M1.5 4a1 1 0 0 1 1-1H6l1.5 2h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z"/></symbol>
<symbol id="mdview-file" viewBox="0 0 16 16"><path d="M4 1.5h5l3.5 3.5v9H4z M9 1.5v4h3.5"/></symbol>
<symbol id="mdview-chevron" viewBox="0 0 16 16"><path d="m6 4 4 4-4 4"/></symbol></svg>`

export function treeRows(
  branch: Branch,
  current = '',
  descendants: readonly Branch[] = [],
): string {
  const rows = branch.entries.map((entry) => {
    const href = childHref(branch.href, entry)
    const active = href === current ? ' aria-current="page"' : ''
    const child = descendants[0]?.href === href ? descendants[0] : undefined
    const name = Bun.escapeHTML(entry.name)
    const toggle = entry.expandable
      ? `<button type="button" class="tree-toggle" value="${href}" aria-label="Toggle ${name}" aria-expanded="${child !== undefined}">${icon('chevron')}</button>`
      : ''
    const link = `<a href="${href}"${active}>${icon(entry.directory ? 'folder' : 'file')}<span>${name}</span></a>`
    const children = toggle
      ? `<ul${child ? '' : ' hidden'}>${child ? treeRows(child, current, descendants.slice(1)) : ''}</ul>`
      : ''
    return `<li><div class="tree-row">${toggle}${link}</div>${children}</li>`
  })
  return rows.join('') || '<li class="tree-note">No subfolders or Markdown files.</li>'
}

export function sidebar(
  name: string,
  current: string,
  root: Branch,
  descendants: readonly Branch[],
): string {
  return `<a class="skip-link" href="#mdview-main">Skip to document</a>
<div class="mobile-bar"><button type="button" id="mdview-files" aria-haspopup="dialog"><span aria-hidden="true">☰</span> Files</button></div>
<aside id="mdview-sidebar">
<header><span class="brand">mdview</span><button type="button" id="mdview-close" aria-label="Close files">×</button></header>
${symbols}
<nav id="mdview-tree" aria-label="File tree" data-current="${current}">
<a class="tree-root" href="/"${current === '/' ? ' aria-current="page"' : ''}>${icon('folder')}<span>${Bun.escapeHTML(name)}</span></a>
<ul>${treeRows(root, current, descendants)}</ul>
</nav></aside>
<dialog id="mdview-drawer" aria-label="Files"></dialog>`
}
