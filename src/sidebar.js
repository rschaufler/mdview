/// <reference lib="dom" />
/// <reference lib="dom.iterable" />

/** @param {string} id */
function element(id) {
  const found = document.querySelector('#' + id)
  if (!(found instanceof HTMLElement)) throw new Error('Missing ' + id)
  return found
}

const panel = element('mdview-sidebar')
const nav = element('mdview-tree')
const drawer = element('mdview-drawer')
if (!(drawer instanceof HTMLDialogElement)) throw new Error('Expected file drawer')
const files = element('mdview-files')
const close = element('mdview-close')
const key = 'mdview:file-tree'
let saved = new URLSearchParams()
try {
  saved = new URLSearchParams(sessionStorage.getItem(key) ?? '')
} catch {
  // Storage can be unavailable in private browsing.
}
const expanded = new Set(saved.getAll('folder'))
for (const button of nav.querySelectorAll('button')) {
  if (button.getAttribute('aria-expanded') === 'true') expanded.add(button.value)
}

let scroll = Number(saved.get('scroll'))
function save() {
  const state = new URLSearchParams({
    scroll: String(nav.clientHeight > 0 ? nav.scrollTop : scroll),
    current: nav.dataset.current ?? '',
  })
  for (const folder of expanded) state.append('folder', folder)
  try {
    sessionStorage.setItem(key, state.toString())
  } catch {
    // Navigation still works without storage.
  }
}

function revealCurrent() {
  const active = nav.querySelector('[aria-current="page"]')
  if (!active || nav.clientHeight === 0) return
  const row = active.getBoundingClientRect()
  const viewport = nav.getBoundingClientRect()
  if (row.top < viewport.top) nav.scrollTop += row.top - viewport.top
  if (row.bottom > viewport.bottom) nav.scrollTop += row.bottom - viewport.bottom
}

/** @param {Element} parent */
function restore(parent) {
  return Promise.all(
    Array.from(parent.querySelectorAll('button'))
      .filter(
        (button) => button.getAttribute('aria-expanded') === 'false' && expanded.has(button.value),
      )
      .map((button) => openBranch(button)),
  )
}

/** @param {HTMLButtonElement} button */
async function openBranch(button) {
  const folder = button.value
  const list = button.parentElement?.nextElementSibling
  if (!(list instanceof HTMLUListElement)) return
  button.setAttribute('aria-expanded', 'true')
  list.hidden = false
  expanded.add(folder)
  const status = document.createElement('li')
  status.className = 'tree-note'
  status.setAttribute('role', 'status')
  status.textContent = 'Loading…'
  list.replaceChildren(status)
  try {
    const query = new URLSearchParams({ dir: decodeURIComponent(folder) })
    const response = await fetch('/__mdview/tree?' + query.toString())
    if (!response.ok) throw new Error('Directory unavailable')
    const rows = await response.text()
    if (!status.isConnected) return
    list.innerHTML = rows
    for (const link of list.querySelectorAll('.tree-row a')) {
      if (link.getAttribute('href') === nav.dataset.current)
        link.setAttribute('aria-current', 'page')
    }
    await restore(list)
  } catch {
    if (!status.isConnected) return
    status.textContent = 'Could not load folder. '
    const retry = document.createElement('button')
    retry.type = 'button'
    retry.textContent = 'Retry'
    retry.addEventListener('click', () => {
      button.focus()
      void openBranch(button)
    })
    status.append(retry)
  }
}

nav.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return
  const button = event.target.closest('button')
  if (button === null || !button.classList.contains('tree-toggle')) return
  if (button.getAttribute('aria-expanded') === 'false') {
    void openBranch(button)
    return
  }
  button.setAttribute('aria-expanded', 'false')
  const list = button.parentElement?.nextElementSibling
  if (!(list instanceof HTMLUListElement)) return
  list.hidden = true
  list.replaceChildren()
  for (const path of expanded) {
    if (path.startsWith(button.value)) expanded.delete(path)
  }
})

files.addEventListener('click', () => {
  drawer.append(panel)
  drawer.showModal()
  nav.scrollTop = scroll
  close.focus()
  revealCurrent()
})
drawer.addEventListener('close', () => {
  drawer.before(panel)
  files.focus()
})
nav.addEventListener('scroll', () => {
  if (nav.clientHeight > 0) scroll = nav.scrollTop
})
close.addEventListener('click', () => {
  drawer.close()
})
drawer.addEventListener('click', (event) => {
  if (event.target === drawer) drawer.close()
})
matchMedia('(min-width: 768px)').addEventListener('change', (event) => {
  if (event.matches && drawer.open) drawer.close()
})
window.addEventListener('pagehide', save)
await restore(nav)
nav.scrollTop = scroll
if (saved.get('current') !== nav.dataset.current) revealCurrent()
