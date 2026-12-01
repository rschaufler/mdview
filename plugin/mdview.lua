if vim.g.loaded_mdview then return end
vim.g.loaded_mdview = true

vim.api.nvim_create_user_command(
  'MdviewOpen',
  function(args) require('mdview').open(args.args ~= '' and vim.fn.fnamemodify(args.args, ':p') or nil) end,
  { nargs = '?', complete = 'file', desc = 'Open a Markdown file in the browser' }
)

vim.api.nvim_create_user_command('MdviewStop', function() require('mdview').stop() end, { desc = 'Stop the mdview servers' })

vim.keymap.set('n', '<Plug>(mdview-open)', function() require('mdview').open() end, { desc = 'Open this Markdown file in the browser' })
