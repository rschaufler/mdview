# mdview

Render Markdown files as GitHub-style pages in the browser. Runs on Bun only.

```sh
mdview docs/task-lifecycle.md       # writes /tmp/mdview/task-lifecycle-<hash>.html and opens it
mdview --no-open a.md b.md          # only print the output paths
mdview serve [dir]                  # serve dir on 127.0.0.1 with links and live reload
```

- Parser: Bun's built-in `Bun.markdown` (GFM tables, task lists, autolinks).
- Style: `github-markdown-css`, inlined. Follows the system light/dark setting.
- Frontmatter shows as a YAML block.
- Click an image or Mermaid diagram to enlarge it to the full window. Click again or press Esc to close.
- Code highlighting (highlight.js) and `mermaid` blocks load from a CDN, only when the page has code.

## File mode

`mdview file.md` writes a standalone page to `/tmp/mdview`.

- Relative image and link paths point back to the source directory. A link to another Markdown file opens its raw text.
- The output name is stable per source path. Run `mdview` again and reload the tab.

## Server mode

`mdview serve [dir]` listens on `127.0.0.1` on a free port and prints its URL as the first line.

- Renders each Markdown file on request, so links between Markdown files work. Other files, such as images, are sent as they are.
- Browse the served folder in the left sidebar. On narrow screens, select **Files** to open it. The tree highlights the current page and remembers open folders in the tab.
- Select a chevron to expand a folder or select its name to open it. A folder shows the first available index file in this order (`README.md`, `readme.md`, `index.md`). A folder without an index lists its subfolders and Markdown files.
- Reloads an open page after its file changes.
- Only sends files below `dir`, also through symlinks.
- Refuses requests with an unexpected `Host` header, so other websites cannot read local files through it.
- If stdin is a pipe, closing that pipe stops the server. Editors keep the pipe open while they need the server.

## Neovim

The repository is also a Neovim plugin. Install it with `vim.pack`:

```lua
vim.pack.add { 'https://github.com/rschaufler/mdview' }
```

It adds `:MdviewOpen`, `:MdviewStop` and `<Plug>(mdview-open)`. It maps no keys. Neovim starts one server per project root and stops it on exit. See `:help mdview` and `:checkhealth mdview`.

## Install

Bun is the only requirement. A clone runs as it is.

```sh
git clone https://github.com/rschaufler/mdview.git
ln -sf "$PWD/mdview/src/mdview.ts" ~/.local/bin/mdview
```

## Develop

```sh
bun install       # development tools only
bun test
bun run test:nvim # headless Neovim test of the plugin
bun run check     # oxfmt --check, oxlint (type-aware), tsc (TypeScript 7)
bun run fix       # oxlint --fix, then oxfmt
```

`src/vendor/github-markdown.css` is a copy of [github-markdown-css](https://github.com/sindresorhus/github-markdown-css) 5.9.0 (MIT, see the license file next to it). It keeps mdview free of runtime dependencies. To update it, copy the new `github-markdown.css` over it.

Oxlint has no presets. `.oxlintrc.json` turns on the `correctness`, `suspicious`, `pedantic` and `perf` categories with type-aware rules. It also adds the typescript-eslint `strictTypeChecked` rules that sit outside those categories.

Lua files follow `.stylua.toml`.

## License

[MIT](LICENSE)
