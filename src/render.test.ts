import { describe, expect, test } from 'bun:test'
import { renderPage } from './render.ts'

const SOURCE = '/docs/guide/readme.md'

describe('renderPage', () => {
  test('rebases relative image and link paths onto the source directory', () => {
    const html = renderPage('![d](diagrams/a.svg) [up](../other.md#x)', SOURCE)
    expect(html).toContain('src="file:///docs/guide/diagrams/a.svg"')
    expect(html).toContain('href="file:///docs/other.md#x"')
  })

  test('keeps relative paths and adds live reload in server mode', () => {
    const html = renderPage('![d](diagrams/a.svg) [up](../other.md#x)', SOURCE, {
      events: '/__mdview/events?file=</script>',
    })
    expect(html).toContain('src="diagrams/a.svg"')
    expect(html).toContain('href="../other.md#x"')
    expect(html).toContain(String.raw`new EventSource("/__mdview/events?file=</script>")`)
  })

  test('keeps in-page anchors and absolute URLs', () => {
    const html = renderPage('[a](#intro) [b](https://example.com/x)', SOURCE)
    expect(html).toContain('href="#intro"')
    expect(html).toContain('href="https://example.com/x"')
  })

  test('shows frontmatter as a YAML block instead of a heading', () => {
    const html = renderPage('---\nstatus: current\n---\n\n# Title\n', SOURCE)
    expect(html).toContain('<pre><code class="language-yaml">status: current')
    expect(html).not.toContain('<hr')
  })

  test('loads highlight.js and mermaid only when the document needs them', () => {
    expect(renderPage('plain text', SOURCE)).not.toContain('<script')
    const html = renderPage('```mermaid\ngraph TD; A-->B\n```', SOURCE)
    expect(html).toContain('highlight.min.js')
    expect(html).toContain('mermaid.esm.min.mjs')
  })

  test('adds the click-to-enlarge lightbox only when the document has figures', () => {
    expect(renderPage('plain text', SOURCE)).not.toContain('id="lightbox"')
    expect(renderPage('![d](a.png)', SOURCE)).toContain('id="lightbox"')
  })
})
