# obsidian-tweaks

Small Obsidian plugins, patches, CSS snippets and a vimrc from one vault. Every
piece here exists because something in Obsidian did not do what I wanted and the
fix did not exist yet.

Nothing here has a build step. A plugin is a folder with `main.js` and
`manifest.json` in it — copy the folder into `<vault>/.obsidian/plugins/`,
restart Obsidian, enable it under **Settings → Community plugins → Installed
plugins**. Snippets go in `<vault>/.obsidian/snippets/` and are switched on under
**Settings → Appearance → CSS snippets**.

Written with [Claude Code](https://claude.com/claude-code) against my own setup:
Obsidian 1.13.x on Linux (Wayland), Minimal theme in true-black, Vim mode on.
They are shared as-is rather than maintained as products — see
[Support](#support) at the bottom.

## Plugins

| Plugin | What it does |
|---|---|
| [`vim-display-line-fix`](plugins/vim-display-line-fix) | Stops the vim cursor getting stuck when `j`/`k` are mapped to `gj`/`gk`. Obsidian's display-line motion uses a pixel probe that fails on some lines and returns the cursor to where it started; this gives it a logical-line fallback so movement never dead-ends. |
| [`mobile-key-row`](plugins/mobile-key-row) | A Termux-style extra-key row above the on-screen keyboard on Android: `Esc`, `Tab`, arrows, and sticky `Ctrl`/`Shift`/`Alt`. Makes Vim mode usable on a phone without giving up Gboard. |
| [`corner-hider-trigger`](plugins/corner-hider-trigger) | Hot corners for the Obsidian window. Push the pointer into a screen edge or corner and it runs a list of commands — mine toggles the left sidebar and Hider's "everything". The spot, sensitivity and command list are a `CONFIG` block at the top of `main.js`. |
| [`cpp-inline-auto`](plugins/cpp-inline-auto) | Auto-highlights untagged inline `` `code` `` as C++/asm/shell inside chosen folders, in both Reading view and Live Preview, highlights asm/shell fenced blocks in both views, and adds per-block line numbers. Written to replace Codeblock Customizer, which had stopped keeping up. |
| [`interactive-timeline`](plugins/interactive-timeline) | Renders a ` ```timeline ` code block as a horizontally scrollable month timeline. |

The `data.json` files are deliberately not included — those are my personal
settings, and each plugin writes its own on first run. `cpp-inline-auto` in
particular needs its include/exclude folder lists pointed at your own vault
before it does anything.

## Patches

Two community plugins needed changes that only make sense for my keymap, so they
live here as patch scripts rather than forks. Install the plugin normally from
Community Plugins, then run the script inside its folder:

```
cd <vault>/.obsidian/plugins/<plugin>
python3 apply-local-patches.py
```

Each script explains every edit it makes in its own docstring, refuses to run
twice, and expects a `main.js.orig` backup to exist so a plugin update can be
recovered from. **A plugin update silently reverts all of it** — re-run the
script afterwards.

- [`vimium-navigation`](patches/vimium-navigation) — continuous scroll while a
  key is held instead of one stuttering `scrollBy` per repeat, `f` hints that
  reach the code-block copy button, staying out of the editor so Obsidian's own
  Vim mode keeps Escape and `j`/`k`, working tab keys, and hint keys that arrive
  even when the editor has focus.
- [`leader-hotkeys-obsidian`](patches/leader-hotkeys-obsidian) — makes a
  `Ctrl+A` tmux-style prefix actually workable: listen on the window in the
  capture phase so the key never leaks to other plugins, and stay out of text
  fields and modals so `Ctrl+A` is still Select All where you'd want it.

## Snippets

| Snippet | What it does |
|---|---|
| [`cheatsheet-print.css`](snippets/cheatsheet-print.css) | Dense multi-column layout for **Export to PDF** only — everything is scoped to `.print` / `@media print`, so reading view is untouched. Turns a long note into a printable cheatsheet. |
| [`timestamp-right.css`](snippets/timestamp-right.css) | WhatsApp-style `HH:mm` pinned to the bottom-right of a line in Live Preview. Pairs with [`templates/Timestamp.md`](templates/Timestamp.md), a one-line Templater template that writes the span. |
| [`pdf-invert.css`](snippets/pdf-invert.css) | Inverts embedded PDFs in dark mode — the page canvas only, so text selection, search and links keep working, and `hue-rotate` keeps blue highlights blue. |
| [`text-brightness.css`](snippets/text-brightness.css) | Body text to pure white in dark mode, working around Minimal's true-black text ladder capping at 75% lightness. |
| [`coloured-text.css`](snippets/coloured-text.css) | The opposite: dims body text to `#A0A0A0`, which is easier on an OLED panel. |

`text-brightness.css` and `coloured-text.css` both set `--text-normal` in dark
mode — enable one or the other, not both.

## Vim

[`vim/.obsidian.vimrc`](vim/.obsidian.vimrc) is for the Vimrc Support plugin, and
goes at the **vault root**, not in `.obsidian/`. It is heavily commented, and the
comments are most of the value: which Ctrl-keys have to be `unmap`ped to give
them back to Obsidian and what each one costs you, why it must be `unmap` and not
`nunmap`, why `<Space>` is free where in real vim it isn't, and which motions
come from vim versus from a plugin in each view.

## Support

This is a dump of one person's working setup, not a maintained product. Issues
and PRs are welcome and I'll read them, but I may not act on them. Everything is
MIT — fork it and change whatever you like.
