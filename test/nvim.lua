-- Headless test of the Neovim part: bun run test:nvim
local repo = vim.fs.dirname(vim.fs.dirname(vim.fs.normalize(debug.getinfo(1, 'S').source:sub(2))))
vim.opt.runtimepath:prepend(repo)
vim.cmd.runtime 'plugin/mdview.lua'

local failures = 0
local function check(name, ok, detail)
  print((ok and 'ok   ' or 'FAIL ') .. name .. (ok and '' or (': ' .. vim.inspect(detail))))
  if not ok then failures = failures + 1 end
end

local opened = {}
vim.ui.open = function(url)
  table.insert(opened, url)
  return nil, nil
end

local function curl(url)
  local result = vim.system({ 'curl', '-s', '-o', '/dev/null', '-w', '%{http_code}', url }):wait()
  return vim.trim(result.stdout or '')
end

local root = vim.fs.normalize(vim.uv.fs_realpath(vim.fn.tempname():match '^(.*)/') .. '/mdview-nvim-' .. vim.uv.getpid())
vim.fn.mkdir(root .. '/.git', 'p')
vim.fn.mkdir(root .. '/docs', 'p')
vim.fn.writefile({ '# Home' }, root .. '/README.md')
vim.fn.writefile({ '# My guide' }, root .. '/docs/my guide.md')

local mdview = require 'mdview'

vim.cmd.edit(vim.fn.fnameescape(root .. '/docs/my guide.md'))
vim.cmd 'MdviewOpen'
vim.wait(5000, function() return #opened == 1 end, 50)
check('opens the current file through the server', opened[1] and opened[1]:match '^http://127%.0%.0%.1:%d+/docs/my%%20guide%.md$', opened)
check('the page loads', opened[1] and curl(opened[1]) == '200', opened[1] and curl(opened[1]))

vim.cmd('MdviewOpen ' .. vim.fn.fnameescape(root .. '/README.md'))
vim.wait(1000, function() return #opened == 2 end, 50)
check('reuses the server of the same root', #mdview.status() == 1 and opened[2] and opened[2]:match '/README%.md$', { mdview.status(), opened })

vim.cmd 'enew'
local messages = {}
local notify = vim.notify
vim.notify = function(msg) table.insert(messages, msg) end
vim.cmd 'MdviewOpen'
vim.notify = notify
check('warns in a buffer without a file', messages[1] == 'mdview: needs a saved file', messages)

vim.cmd 'checkhealth mdview'
local health = table.concat(vim.api.nvim_buf_get_lines(0, 0, -1, false), '\n')
check('health check passes', health:find 'OK Bun' ~= nil and health:find 'ERROR' == nil, health)

vim.cmd 'MdviewStop'
vim.wait(2000, function() return curl(opened[1]) == '000' end, 100)
check('stop ends the server', #mdview.status() == 0 and curl(opened[1]) == '000', curl(opened[1]))

vim.fn.delete(root, 'rf')
os.exit(failures == 0 and 0 or 1)
