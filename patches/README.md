# Patches

The upstream `main.js` / `styles.css` are **not** in this repo — they belong to
their own authors and their own licences. Install the plugin from Obsidian's
Community Plugins browser first, then run the script in its folder.

Both scripts patch in place, refuse to run twice, and want a `main.js.orig`
sitting next to `main.js` as the recovery copy:

```
cd <vault>/.obsidian/plugins/vimium-navigation
cp main.js main.js.orig          # first time only, before patching
cp styles.css styles.css.orig    # vimium-navigation only
python3 apply-local-patches.py
```

After a plugin update, restore and re-apply:

```
cp main.js.orig main.js
python3 apply-local-patches.py
```

Upstream projects:

- Vimium Navigation — https://github.com/giuseqpe/obsidian-vimium-navigation
- Leader Hotkeys — https://github.com/tgrosinger/leader-hotkeys-obsidian
