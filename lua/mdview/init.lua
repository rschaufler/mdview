--- Opens Markdown files in the browser through `mdview serve`.
--- One server runs per project root and stops when Neovim quits.
local M = {}

---@class mdview.Config
---@field bun? string Bun executable. Default: "bun".

---@class mdview.Server
---@field proc? vim.SystemObj
---@field url? string
---@field waiting string[] URL paths to open once the server is ready.
---@field stderr string
---@field stopping? boolean

---@type table<string, mdview.Server>
local servers = {}

local repo = vim.fs.dirname(vim.fs.dirname(vim.fs.dirname(vim.fs.normalize(debug.getinfo(1, 'S').source:sub(2)))))

--- Path of the `mdview` command-line script in this repository.
M.script = vim.fs.joinpath(repo, 'src', 'mdview.ts')

---@return mdview.Config
function M.config()
  local config = vim.tbl_extend('force', { bun = 'bun' }, vim.g.mdview or {})
  vim.validate('vim.g.mdview.bun', config.bun, 'string')
  return config
end

local function notify(msg, level) vim.notify('mdview: ' .. msg, level or vim.log.levels.WARN) end

local function show(url)
  local _, err = vim.ui.open(url)
  if err then notify(err, vim.log.levels.ERROR) end
end

local function url_path(root, file)
  local parts = vim.split(file:sub(#root + 2), '/', { plain = true })
  return table.concat(vim.tbl_map(function(part) return vim.uri_encode(part, 'rfc3986') end, parts), '/')
end

local function start(root, path)
  local bun = M.config().bun
  if vim.fn.executable(bun) == 0 then
    notify(('Bun not found (%s). See :checkhealth mdview'):format(bun))
    return
  end

  ---@type mdview.Server
  local server = { waiting = { path }, stderr = '' }
  servers[root] = server
  local stdout = ''
  server.proc = vim.system({ bun, M.script, 'serve', root }, {
    -- An open stdin keeps the server alive. It exits when Neovim closes the pipe.
    stdin = true,
    stdout = function(_, data)
      if not data or server.url then return end
      stdout = stdout .. data
      local url = stdout:match '^(%S+)\n'
      if not url then return end
      vim.schedule(function()
        server.url = url
        for _, waiting in ipairs(server.waiting) do
          show(url .. waiting)
        end
        server.waiting = {}
      end)
    end,
    stderr = function(_, data)
      if data then server.stderr = server.stderr .. data end
    end,
  }, function(result)
    vim.schedule(function()
      if servers[root] == server then servers[root] = nil end
      if not server.stopping and result.code ~= 0 then
        notify(('server stopped (%d): %s'):format(result.code, vim.trim(server.stderr)), vim.log.levels.ERROR)
      end
    end)
  end)
end

--- Opens a Markdown file in the browser. Starts the server for its project root on first use.
---@param file? string Default: the current buffer's file.
function M.open(file)
  file = file or vim.api.nvim_buf_get_name(0)
  local real = file ~= '' and vim.uv.fs_realpath(file) or nil
  if not real or vim.fn.isdirectory(real) == 1 then
    notify 'needs a saved file'
    return
  end
  local root = vim.uv.fs_realpath(vim.fs.root(real, '.git') or vim.fs.dirname(real)) --[[@as string]]
  local path = url_path(root, real)
  local server = servers[root]
  if not server then
    start(root, path)
  elseif server.url then
    show(server.url .. path)
  else
    table.insert(server.waiting, path)
  end
end

--- Stops all servers.
function M.stop()
  for root, server in pairs(servers) do
    server.stopping = true
    if server.proc then server.proc:kill 'sigterm' end
    servers[root] = nil
  end
end

--- Running servers, as project root and URL.
---@return { root: string, url?: string }[]
function M.status()
  local list = {}
  for root, server in pairs(servers) do
    table.insert(list, { root = root, url = server.url })
  end
  return list
end

vim.api.nvim_create_autocmd('VimLeavePre', {
  group = vim.api.nvim_create_augroup('mdview', { clear = true }),
  callback = M.stop,
})

return M
