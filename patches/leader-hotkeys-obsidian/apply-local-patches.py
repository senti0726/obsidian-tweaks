#!/usr/bin/env python3
"""Re-apply local patches to the Leader Hotkeys plugin.

A plugin update overwrites main.js and silently reverts these.
To recover:  cp main.js.orig main.js  (only if .orig is stale) then run this.

Usage:  python3 apply-local-patches.py
It patches main.js in place, refusing to run twice.

Why any of this is needed: the prefix is Ctrl+A, tmux-style, and Ctrl+A is a
key other things already want. Upstream grabs it too bluntly.

The fixes:
  1. Listen on the WINDOW in the capture phase, not the document.
     Vimium Navigation also captures keydown on the document, and it is loaded
     first, so its listener ran first. Upstream's stopPropagation() does not
     stop a listener attached to the same node, so `Ctrl+A p` switched tabs
     AND ran vimium's `p` (open clipboard link), and `Ctrl+A l` also scrolled
     right. Capture on window fires one level earlier than capture on
     document, so stopping there means vimium -- and Obsidian's own hotkey
     system -- never see the key at all. stopImmediatePropagation() is added
     for the same reason.
  2. Stay out of text fields and modals, so Ctrl+A is still Select All where
     you actually use it: the rename box, the search pane, the quick switcher,
     the command palette, Settings. The editor is deliberately NOT exempt --
     the whole point is that `Ctrl+A p` works while typing in a note. The
     check is "an input/textarea, a contenteditable that is not CodeMirror,
     or any open .modal-container".
     The modal check is also what keeps the plugin's own "New keymap" recorder
     usable; without it the recorder could never see a Ctrl+A press.
  3. A lone prefix disarms itself after __LH_TIMEOUT ms. Upstream stays armed
     forever, so a stray Ctrl+A silently eats whatever you type ten minutes
     later. tmux has no timeout either, but tmux is the whole terminal.

Sequences live in data.json, not here.
"""
import sys
import pathlib

HERE = pathlib.Path(__file__).parent
MAIN = HERE / "main.js"

HEADER = """/* Local patches -- see apply-local-patches.py in this folder.
   Change these, then Ctrl+P -> "Reload app without saving". */
var __LH_TIMEOUT=3e3;                  /* ms a lone prefix stays armed */
var __LH_SKIP_WHEN_OPEN=".modal-container";  /* no prefix while this exists */
var __LH_ignore=e=>{
  if(e.isComposing)return!0;
  if(activeDocument.querySelector(__LH_SKIP_WHEN_OPEN))return!0;
  let t=e.target instanceof Element?e.target:null;
  if(!t)return!1;
  if(t.closest("input,textarea"))return!0;
  let n=t.closest('[contenteditable="true"]');
  return!!(n&&!n.closest(".cm-editor"));
};
var __LH_expire=m=>{
  if(m.stateKind()===1&&m.__lhArmedAt&&Date.now()-m.__lhArmedAt>__LH_TIMEOUT)
    m.currentState=0,m.currentSequence=[],m.currentMatches=[];
};
"""

# --- 1 + 3. the key handler ------------------------------------------------
OLD_HANDLER = (
    'this.handleKeyDown=e=>{let t=c.fromEvent(e),n=this.machine.advance(t);'
    'if(this.machine.stateKind()!==0&&(e.preventDefault(),e.stopPropagation(),'
    'n===4)){let s=this.machine.fullMatch();this.emit(s)}};'
)
NEW_HANDLER = (
    'this.handleKeyDown=e=>{if(__LH_ignore(e))return;__LH_expire(this.machine);'
    'let t=c.fromEvent(e),n=this.machine.advance(t);'
    'if(this.machine.stateKind()!==0){'
    'e.preventDefault(),e.stopPropagation(),e.stopImmediatePropagation(),'
    'this.machine.__lhArmedAt=Date.now();'
    'if(n===4){let s=this.machine.fullMatch();this.emit(s)}}};'
)

# --- 2. window capture instead of document capture -------------------------
OLD_REGISTER = (
    'this.registerDomEvent(document,"keydown",this.matchHandler.handleKeyDown,'
    '{capture:!0}),l(\'Registered capture-phase "keydown" listener on document.\')'
)
NEW_REGISTER = (
    'this.registerDomEvent(activeWindow,"keydown",this.matchHandler.handleKeyDown,'
    '{capture:!0}),l(\'Registered capture-phase "keydown" listener on window.\')'
)

EDITS = [
    ("key handler (guards + timeout + stopImmediatePropagation)", OLD_HANDLER, NEW_HANDLER),
    ("window capture instead of document capture", OLD_REGISTER, NEW_REGISTER),
]


def main() -> int:
    src = MAIN.read_text()

    if "__LH_ignore" in src:
        print("main.js is already patched -- nothing to do.")
        print("To start over:  cp main.js.orig main.js && python3", __file__)
        return 0

    for name, old, _new in EDITS:
        if src.count(old) != 1:
            print(f"ABORT: anchor for '{name}' matched {src.count(old)} times, "
                  f"expected 1. The plugin changed; re-derive the patch.",
                  file=sys.stderr)
            return 1

    for name, old, new in EDITS:
        src = src.replace(old, new)
        print(f"patched: {name}")

    MAIN.write_text(HEADER + src)
    print(f"wrote {MAIN}")
    print('Now: Ctrl+P -> "Reload app without saving"')
    return 0


if __name__ == "__main__":
    sys.exit(main())
