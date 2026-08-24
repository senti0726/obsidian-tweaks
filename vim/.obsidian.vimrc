" Obsidian vimrc — loaded by the Vimrc Support plugin.
"
" This file MUST be at the vault root and named exactly `.obsidian.vimrc`.
" That is the plugin's built-in default ("Vimrc file name" setting). The old
" copy at .obsidian/vimrc was never being read, because the setting was never
" changed away from the default.

" Leave insert mode with jj (Caps Lock is also mapped to Esc at the OS level)
imap jj <Esc>


" ---------------------------------------------------------------------------
" Hand Ctrl-keys back to Obsidian
" ---------------------------------------------------------------------------
"
" Obsidian's editor runs a bundled CodeMirror vim. Any key in vim's built-in
" keymap is consumed there and never reaches Obsidian's hotkey system, so the
" Obsidian shortcut silently does nothing. `unmap` deletes the vim binding and
" lets the key fall through — this is the sanctioned fix; Obsidian's own source
" removes <C-w> the same way, with the comment "our hotkeys take precedence".
"
" NOTE: it must be plain `unmap`, not `nunmap`. These entries carry no mode
" context, and `nunmap` only matches bindings explicitly tagged normal-mode —
" it would fail with "No such mapping".

unmap <C-o>     " Quick switcher        (was: jump back in jumplist)
unmap <C-p>     " Command palette       (was: duplicate of k)
unmap <C-n>     " New note              (was: duplicate of j)
unmap <C-e>     " Toggle reading view   (was: scroll down one line)
unmap <C-i>     " Italic                (was: jump forward in jumplist)
unmap <C-b>     " Bold                  (was: page up)
unmap <C-f>     " Search in file        (was: page down)

" To keep any one of these as vim instead of Obsidian, delete that line.
"
" What you give up, and what replaces it:
"   jumplist <C-o>/<C-i>  ->  Obsidian's own history: Ctrl+Alt+Left / Right
"   paging   <C-f>/<C-b>  ->  <C-d> / <C-u> (still mapped, half-page)
"   scroll   <C-e>        ->  <C-y> is still mapped; or zz / zt / zb
"
" Deliberately left to vim:
"   <C-d> <C-u>   half-page scroll — Obsidian binds neither
"   <C-y>         scroll up one line — Obsidian binds nothing here on Linux
"   <C-v>         visual block mode — pasting in insert mode still works
"   <C-w>         delete-word-back in insert mode; Obsidian already wins in
"                 normal mode, so close-tab is unaffected
"   <C-c>         acts as Esc, which is usually what you want in normal mode


" ---------------------------------------------------------------------------
" <C-a> is gone — it is the Leader Hotkeys prefix now
" ---------------------------------------------------------------------------
"
" Ctrl+A is the tmux-style prefix: Ctrl+A p = previous tab, Ctrl+A l = pane to
" the right, and so on. The full table is in
" others/Keybindings/Obsidian keys.md; the sequences live in
" .obsidian/plugins/leader-hotkeys-obsidian/data.json.
"
" There is no `unmap` to write here, because the key never arrives. The plugin
" captures keydown on the *window*, one propagation step above the document,
" so Ctrl+A is swallowed before CodeMirror — and before Obsidian's own hotkey
" system and the Vimium Navigation plugin — ever sees it.
"
" What that costs is vim's <C-a>, increment the number under the cursor. It
" moves to the <Space> leader below. <C-x> still works untouched; it gets a
" <Space> twin only so the pair stays symmetric under one hand.
nmap <Space>a <C-a>
nmap <Space>X <C-x>


" ---------------------------------------------------------------------------
" Vimium-style navigation
" ---------------------------------------------------------------------------
"
" `exmap` defines an Ex command, `obcommand` runs an Obsidian command by its
" internal id, and `nmap` puts a normal-mode key on it. The ids below were
" read out of Obsidian's own obsidian.asar, not recalled.
"
" This half only covers the EDITOR. Reading view has no vim in it at all, so
" j/k/gg/G there come from the Vim Scrolling plugin, and Vimium's `f` click
" markers come from the Vimium plugin on Alt+Shift+F.

exmap tabnext obcommand workspace:next-tab
exmap tabprev obcommand workspace:previous-tab

" Vimium's tab keys. NOTE: this costs you vim's `J` (join lines) and `K`.
"
" Direction matters: the vimium-navigation plugin binds J to the tab on the
" LEFT and K to the tab on the right, matching Vimium in the browser. These
" two lines are the editor-side half of the same pair, so they must agree --
" otherwise J means "previous" in reading view and "next" in Live Preview.
nmap J :tabprev<CR>
nmap K :tabnext<CR>

" vim's own tab keys, mapped as well — nothing else uses them. If you want
" `J` back for joining lines, delete the two lines above and use these.
nmap gt :tabnext<CR>
nmap gT :tabprev<CR>
"
" These stay in vim's own direction (gt = next), which is why they are listed
" separately rather than as aliases of J/K.



" ---------------------------------------------------------------------------
" Vimium verbs on the <Space> leader — Live Preview and Source mode
" ---------------------------------------------------------------------------
"
" The vimium-navigation plugin never fires inside the editor. Its
" __vnEditorActive guard bails the moment a keystroke lands in a
" .markdown-source-view, regardless of the "Reading view only" setting. So in
" Live Preview, everything below has to come from vim — which is what these
" lines are.
"
" <Space> is the one genuinely free key. Obsidian's bundled CodeMirror vim has
" no <Space> binding at all — grep obsidian.asar for keys:"<Space>" and you get
" zero hits — so unlike real vim, nothing is being taken away here.
"
" Vimium's bare letters are all spoken for in normal mode, which is the whole
" reason they are behind a leader rather than on the plain key:
"
"   f  find-char        x  delete-char      t  till
"   r  replace-char     H/L  screen top/bottom     ?  search backwards
"
" J and K are the exception, mapped bare further up, because tab switching is
" worth vim's join and keyword-lookup. That pair is what makes Shift+J/Shift+K
" work in Live Preview.

exmap back obcommand app:go-back
exmap forward obcommand app:go-forward
exmap closetab obcommand workspace:close
exmap newtab obcommand workspace:new-tab
exmap hints obcommand vimium-navigation:show-link-hints

" Vimium's H and L. Obsidian's own Ctrl+Alt+Left / Right do the same thing.
nmap <Space>h :back<CR>
nmap <Space>l :forward<CR>

" Vimium's x and t. Ctrl+W already closes a tab; this is for the home row.
nmap <Space>x :closetab<CR>
nmap <Space>t :newtab<CR>

" Vimium's f — label every link and button on screen, type the label to click
" it. This one needs the local plugin patch that lets hint keys through while
" hints are on screen; without it the labels appear and the letters you type
" go into the note instead. See apply-local-patches.py, edit 13.
nmap <Space>f :hints<CR>

" Deliberately not mapped: the plugin's omnibar. Alt+S is the quick switcher
" and does the same job better.


" ---------------------------------------------------------------------------
" Shared core — identical in nvim, VS Code and JetBrains
" ---------------------------------------------------------------------------
"
" These five behave the same in every editor with vim keys on this machine.
" The other three copies live in:
"   nvim       ~/dev/dotfiles/nvim/.config/nvim/lua/config/keymaps.lua
"   VS Code    the same nvim config, loaded through vscode-neovim
"   JetBrains  ~/dev/dotfiles/jetbrains/.ideavimrc
" Change one, change the rest.
"
"   y / p     system clipboard      <- the `set clipboard` below
"   jj        leave insert mode     <- mapped at the top of this file
"   j / k     move by display line
"   <Space>   leader                <- Obsidian has no leader; nothing to set
"   <Esc>     clear search highlight

" Yank and put go through the system clipboard, so plain `y` and `p` move text
" between Obsidian and everything else -- no more "+y / "+p. The plugin syncs
" the vim yank register with the clipboard in both directions on every keypress;
" `unnamed` and `unnamedplus` are the same thing here, there is no X11-style
" split between the two selections inside Electron.
set clipboard=unnamed

" Move by what a line looks like on screen rather than by paragraph. This
" matters far more here than in nvim: vault notes are long wrapped prose, so an
" unwrapped `j` can jump most of a screen.
"
" Unlike the nvim copy this cannot check for a count first -- CodeMirror's vim
" has no expression mappings -- so `5j` here is five DISPLAY lines, not five
" real ones. Line numbers are off in this vault anyway (showLineNumber: false),
" so there is nothing for a count to line up against.
nmap j gj
nmap k gk
vmap j gj
vmap k gk

" Drop the highlight left over from a `/` search. `noh` is a real ex command in
" Obsidian's bundled CodeMirror vim, not something the Vimrc plugin adds.
" If this ever swallows an <Esc> you wanted for cancelling a pending operator,
" this one line is the whole cost -- delete it.
nmap <Esc> :noh<CR>
