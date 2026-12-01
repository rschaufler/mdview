local M = {}

function M.check()
  local mdview = require 'mdview'
  vim.health.start 'mdview'

  local ok, config = pcall(mdview.config)
  if not ok then
    vim.health.error('Invalid vim.g.mdview: ' .. tostring(config))
    return
  end

  if vim.fn.executable(config.bun) == 0 then
    vim.health.error(('Bun not found: %s'):format(config.bun), { 'Install Bun: https://bun.sh', 'Or set vim.g.mdview = { bun = "/path/to/bun" }' })
    return
  end
  local version = vim.system({ config.bun, '--version' }, { text = true }):wait()
  vim.health.ok(('Bun %s'):format(vim.trim(version.stdout or '')))

  if vim.uv.fs_stat(mdview.script) then
    vim.health.ok('Script: ' .. mdview.script)
  else
    vim.health.error('Script missing: ' .. mdview.script)
  end

  local servers = mdview.status()
  if #servers == 0 then vim.health.info 'No server running' end
  for _, server in ipairs(servers) do
    vim.health.info(('Server for %s: %s'):format(server.root, server.url or 'starting'))
  end
end

return M
