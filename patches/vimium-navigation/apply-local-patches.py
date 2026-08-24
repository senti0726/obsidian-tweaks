#!/usr/bin/env python3
"""Re-apply local patches to the Vimium Navigation plugin.

A plugin update overwrites main.js and styles.css and silently reverts these.
To recover:  cp main.js.orig main.js  (only if .orig is stale) then run this.

Usage:  python3 apply-local-patches.py
It patches main.js/styles.css in place, refusing to run twice.

The fixes:
  1. Continuous scrolling while j/k/h/l is held. Upstream fires a fresh native
     smooth scrollBy per keypress, and each one cancels the previous, so the
     motion stutters; it also depends on OS autorepeat, whose ~600ms initial
     delay puts a dead stop between the first step and the repeat stream.
     Replaced with one rAF loop driven by keydown/keyup, so a held key scrolls
     at a constant velocity from the moment it goes down.
  2. `f` can hint the code-block copy button. Obsidian hides it with
     `pre:not(:hover) > button.copy-code-button { display: none }` and the hint
     collector drops anything computing to display:none, so it was unreachable.
     Now revealed only while hints are on screen.
  3. The plugin stays out of the editor, so Obsidian's own Vim mode keeps
     Escape and j/k. A "Reading view only" setting, on by default. The single
     exception is hint mode - see 13.
  4. d / u are j / k at 2x, not half-page jumps.
  5. The editor cursor is no longer dimmed.
  6. Tab keys work at all. leaves() aborted Obsidian's leaf walk after one
     leaf, so `x` was a no-op and J/K always jumped to the first tab; an empty
     tab (what `t` creates) was also filtered out of the list entirely.
  7. Reading view responds to the first keypress rather than needing a click.
 13. Hint keys reach the plugin even when the editor has focus, so `f` hints
     work in Live Preview. Bound to <Space>f in .obsidian.vimrc; the plugin's
     own key handling is still off in the editor the rest of the time.
"""
import re
import sys
import pathlib

HERE = pathlib.Path(__file__).parent
MAIN = HERE / "main.js"
CSS = HERE / "styles.css"

HEADER = """/* Local patches -- see apply-local-patches.py in this folder.
   Tune these six numbers, then Ctrl+P -> "Reload app without saving". */
var __VN_SCROLL_MAX_VELOCITY=1800;  /* px per second while a key is held */
var __VN_SCROLL_TAU=.075;           /* single-tap easing; lower = snappier */
var __VN_SCROLL_COAST=.10;          /* seconds of glide after you let go */
var __VN_SCROLL_HOLD_DELAY=0;       /* seconds before a held key engages */
var __VN_SCROLL_RAMP=.10;           /* seconds to reach full held speed */
var __VN_SCROLL_FAST_MULTIPLIER=2;  /* d/u are j/k at this speed multiple */
"""

# --- 1. the scroll animator ------------------------------------------------
OLD_SCROLL = (
    'scroll(t,e){this.activeScroller().scrollBy({left:t,top:e,'
    'behavior:this.settings.smoothScroll?"smooth":"auto"})}'
)
NEW_SCROLL = (
    'scroll(t,e){let o=this.activeScroller();'
    'if(!this.settings.smoothScroll){this.cancelSmoothScroll(),'
    'o.scrollBy({left:t,top:e,behavior:"auto"});return}'
    'let n=this.__vnScroll;'
    '(!n||n.el!==o)&&(this.__vnStopLoop(),n=this.__vnScroll={el:o,dx:0,dy:0,raf:0,last:0});'
    'let a=this.__vnKey,H=this.__vnHold;'
    'a&&"jkhldu".indexOf(a)>=0&&(!H||H.key!==a||H.released)&&'
    '(H=this.__vnHold={key:a,dx:Math.sign(t),dy:Math.sign(e),'
    'at:performance.now(),released:0,peak:0,'
    'mult:"du".indexOf(a)>=0?__VN_SCROLL_FAST_MULTIPLIER:1});'
    # while a hold drives the scroll, autorepeat keydowns must not also stack up
    'if(!(H&&!H.released&&this.__vnRepeat)){'
    'let u=H?H.mult:1,'
    'c=Math.max(this.settings.scrollStep,__VN_SCROLL_MAX_VELOCITY*__VN_SCROLL_COAST)*u;'
    'n.dx=Math.max(-c,Math.min(c,n.dx+t)),n.dy=Math.max(-c,Math.min(c,n.dy+e))}'
    'n.raf||(n.last=performance.now(),n.raf=requestAnimationFrame(this.__vnScrollStep))}'
    '__vnStopLoop(){let t=this.__vnScroll;'
    't&&(t.raf&&cancelAnimationFrame(t.raf),this.__vnScroll=void 0)}'
    'cancelSmoothScroll(){this.__vnHold=void 0,this.__vnStopLoop()}'
    '__vnKeyUp=t=>{let e=this.__vnHold;'
    'e&&e.key===t.key&&!e.released&&(e.released=performance.now())};'
    '__vnBlur=()=>{this.__vnHold=void 0};'
    '__vnScrollStep=t=>{let e=this.__vnScroll;if(!e)return;'
    'let i=Math.max(0,Math.min((t-e.last)/1e3,.05));e.last=t;'
    'let M=__VN_SCROLL_MAX_VELOCITY,o=1-Math.exp(-i/__VN_SCROLL_TAU),'
    'px=e.dx*o,py=e.dy*o;e.dx-=px,e.dy-=py;'
    'let hx=0,hy=0,H=this.__vnHold,mu=H?H.mult:1;'
    'if(H){let f;'
    'if(H.released){let d=1-(t-H.released)/1e3/__VN_SCROLL_COAST;'
    'f=H.peak*Math.max(0,d),d<=0&&(this.__vnHold=void 0)}'
    'else f=__VN_SCROLL_RAMP<=0?1:Math.max(0,Math.min(1,'
    '((t-H.at)/1e3-__VN_SCROLL_HOLD_DELAY)/__VN_SCROLL_RAMP)),H.peak=f;'
    'f>0&&(hx=H.dx*M*mu*f*i,hy=H.dy*M*mu*f*i)}'
    'let mx=px+hx,my=py+hy,c=M*mu*i;'
    'Math.abs(mx)>c&&(mx=Math.sign(mx)*c),Math.abs(my)>c&&(my=Math.sign(my)*c);'
    'let sl=e.el.scrollLeft,st=e.el.scrollTop;'
    'e.el.scrollLeft=sl+mx,e.el.scrollTop=st+my;'
    'let vx=e.el.scrollLeft-sl,vy=e.el.scrollTop-st;'
    'Math.abs(vx)<Math.abs(mx)-.5&&(e.dx=0),Math.abs(vy)<Math.abs(my)-.5&&(e.dy=0);'
    'Math.abs(e.dx)>.5||Math.abs(e.dy)>.5||this.__vnHold?'
    'e.raf=requestAnimationFrame(this.__vnScrollStep):(e.raf=0,this.__vnScroll=void 0)};'
)

# --- 2. gg / G jump directly and must not fight the loop -------------------
OLD_TOP = 'case"top":{this.activeScroller().scrollTo({top:0,'
NEW_TOP = 'case"top":{this.cancelSmoothScroll(),this.activeScroller().scrollTo({top:0,'
OLD_BOT = 'case"bottom":{let e=this.activeScroller();e.scrollTo('
NEW_BOT = 'case"bottom":{this.cancelSmoothScroll();let e=this.activeScroller();e.scrollTo('

# --- 3. tell scroll() which key caused it, so only j/k/h/l start a hold ----
# note: this sits inside a comma expression -- it is `,s.action){`, not `if(s.action){`
OLD_DISPATCH = (
    's.action){if(s.action==="newLeaf"&&t.key!=="t")return;this.runAction(s.action)}'
)
NEW_DISPATCH = (
    's.action){if(s.action==="newLeaf"&&t.key!=="t")return;'
    'this.__vnKey=t.key,this.__vnRepeat=t.repeat,this.runAction(s.action),this.__vnKey=void 0}'
)

# --- 4. listen for the key coming back up ----------------------------------
OLD_REG = 'this.registerDomEvent(activeDocument,"keydown",this.onKeyDown,{capture:!0}),'
NEW_REG = (
    'this.registerDomEvent(activeDocument,"keydown",this.onKeyDown,{capture:!0}),'
    'this.registerDomEvent(activeDocument,"keyup",this.__vnKeyUp,{capture:!0}),'
    'this.registerDomEvent(activeWindow,"blur",this.__vnBlur),'
)

# --- 5. reveal hover-only controls while hints are up ----------------------
OLD_SHOW = 'showHints(t){this.clearHints();let e=["a[href]",'
NEW_SHOW = ('showHints(t){this.clearHints(),'
            'activeDocument.body.classList.add("vimium-reveal-hover");let e=["a[href]",')
OLD_CLEAR = 'clearHints(){this.hints.forEach(t=>t.marker.remove()),this.hints=[],this.hintInput=""}'
NEW_CLEAR = ('clearHints(){activeDocument.body.classList.remove("vimium-reveal-hover"),'
             'this.hints.forEach(t=>t.marker.remove()),this.hints=[],this.hintInput=""}')
# this early return skipped clearHints, so the reveal class would stick on
OLD_EMPTY = ',!this.hints.length){new l.Notice("No clickable targets found");return}'
NEW_EMPTY = ',!this.hints.length){this.clearHints(),new l.Notice("No clickable targets found");return}'

# --- 6. stay out of the editor entirely -----------------------------------
# Upstream swallows Escape with stopImmediatePropagation before CodeMirror sees
# it, so Obsidian's own Vim mode can never leave insert -- and that same Escape
# puts THIS plugin into normal mode, where it starts eating j/k too. The bail on
# editor focus is an unconditional bug fix; the reading-view-only restriction on
# top of it is the new setting, on by default.
OLD_GUARD_FN = 'activeScroller(){let t=activeDocument.querySelector(".workspace-leaf.mod-active")'
NEW_GUARD_FN = (
    # The offsetParent test matters: switching a note to reading view HIDES the
    # source view rather than removing it, so a bare .closest() match can be
    # satisfied by an editor that is display:none and cannot possibly be typed
    # into. offsetParent is null for anything inside a display:none subtree.
    '__vnEditorActive(t){let e=this.asElement(t.target),'
    'i=e&&e.closest(".markdown-source-view,.cm-editor");'
    'if(i&&i.offsetParent)return!0;'
    'if(!this.settings.readingViewOnly)return!1;'
    'let s=this.app.workspace.getActiveViewOfType(l.MarkdownView);'
    'return!!s&&s.getMode()!=="preview"}'
    'activeScroller(){let t=activeDocument.querySelector(".workspace-leaf.mod-active")'
)

OLD_GUARD_CALL = (
    'if(t.key==="Escape"){t.preventDefault(),t.stopImmediatePropagation(),'
    'this.setMode("normal");return}if(this.mode!=="insert")'
)
NEW_GUARD_CALL = (
    # `this.mode!=="hint"` is what lets <Space>f work in Live Preview. The guard
    # below is the reason the plugin never touches the editor, but hint mode is
    # the one moment we WANT it to: the labels are already on screen, and the
    # letters you type to pick one have to reach handleHintKey instead of being
    # typed into the note. showHints() ends with setMode("hint") and every exit
    # path -- a hit, a dead end, Escape -- ends with setMode("normal"), so the
    # window where the editor is deaf is exactly as long as the labels are up.
    'if(this.mode!=="hint"&&this.__vnEditorActive(t))return;'
    'if(t.key==="Escape"){t.preventDefault(),t.stopImmediatePropagation(),'
    'this.setMode("normal");return}'
    # Don't stay stuck in insert mode after leaving the editor. onFocusIn enters
    # insert mode whenever an editable takes focus, and the ONLY thing that ever
    # left it again was onPointerDown -- a literal click. So flipping a note from
    # Live Preview to reading view left the plugin deaf until the page was
    # clicked once. Heal here, then fall through, so the key that noticed the
    # problem still does its job instead of being swallowed as a mode change.
    'this.mode==="insert"&&!this.isEditable(t.target)&&'
    '!this.isEditable(activeDocument.activeElement)&&this.setMode("normal");'
    'if(this.mode!=="insert")'
)

# --- 7. the setting itself -------------------------------------------------
OLD_DEFAULTS = 'sequenceTimeout:700,showModeBadge:!0}'
NEW_DEFAULTS = 'sequenceTimeout:700,showModeBadge:!0,readingViewOnly:!0}'

OLD_LOAD = 'showModeBadge:typeof e.showModeBadge=="boolean"?e.showModeBadge:g.showModeBadge}'
NEW_LOAD = (
    'showModeBadge:typeof e.showModeBadge=="boolean"?e.showModeBadge:g.showModeBadge,'
    'readingViewOnly:typeof e.readingViewOnly=="boolean"?e.readingViewOnly:g.readingViewOnly}'
)

OLD_TAB = (
    '.setName("Show mode badge").addToggle(e=>e.setValue(this.plugin.settings.showModeBadge)'
    '.onChange(async i=>{this.plugin.settings.showModeBadge=i,'
    'await this.plugin.saveSettings()}))}'
)
NEW_TAB = (
    '.setName("Show mode badge").addToggle(e=>e.setValue(this.plugin.settings.showModeBadge)'
    '.onChange(async i=>{this.plugin.settings.showModeBadge=i,'
    'await this.plugin.saveSettings()})),'
    'new l.Setting(this.containerEl).setName("Reading view only")'
    '.setDesc("Ignore every key while a note is in Live Preview or Source mode, so '
    'Obsidian\\u2019s own Vim mode owns the editor. Keys in the editor are ignored either '
    'way; this also covers the case where the editor is not focused.")'
    '.addToggle(e=>e.setValue(this.plugin.settings.readingViewOnly)'
    '.onChange(async i=>{this.plugin.settings.readingViewOnly=i,'
    'await this.plugin.saveSettings()}))}'
)

# --- 8. d/u become fast j/k instead of half-page jumps ---------------------
OLD_HALFPAGE = (
    'case"halfPageDown":this.moveEditorCursorByHalfPage(1)||'
    'this.scroll(0,this.activeScroller().clientHeight*.5);break;'
    'case"halfPageUp":this.moveEditorCursorByHalfPage(-1)||'
    'this.scroll(0,this.activeScroller().clientHeight*-.5);break;'
)
NEW_HALFPAGE = (
    'case"halfPageDown":this.moveEditorCursorByHalfPage(1)||'
    'this.scroll(0,this.settings.scrollStep*__VN_SCROLL_FAST_MULTIPLIER);break;'
    'case"halfPageUp":this.moveEditorCursorByHalfPage(-1)||'
    'this.scroll(0,-this.settings.scrollStep*__VN_SCROLL_FAST_MULTIPLIER);break;'
)
# the internal action names stay "halfPage*" though they no longer half-page
OLD_HELP = '["d / u","Half-page down / up"]'
NEW_HELP = '["d / u","Scroll fast (2x j/k)"]'

# --- 10. leaves() only ever saw ONE tab ------------------------------------
# The real cause of "x does nothing" and "J/K always land on the first tab".
# Obsidian's iterateLeaves aborts the entire walk as soon as the callback
# returns anything truthy:
#     else if (e instanceof jD) { if (t(e)) return !0 }
# Upstream passes `e=>t.push(e)`. An arrow with an expression body RETURNS the
# expression, and Array.push returns the new length -- 1 for the first leaf,
# which is truthy. So the traversal stopped on leaf one and leaves() has always
# been a one-element list. Everything downstream then misbehaves quietly:
#   * currentLeaf() is undefined on every tab but the first, so `x` was
#     `undefined?.detach()` -- a no-op.
#   * cycleLeaf() rotates a list of length 1, so J and K both resolve to
#     e[0] no matter which tab you are on, and pressing again does nothing.
# A braced body returns undefined and lets the walk finish.
OLD_ITER = 'iterateAllLeaves(e=>t.push(e))'
NEW_ITER = 'iterateAllLeaves(e=>{t.push(e)})'

# --- 11. an empty tab is still a tab --------------------------------------
# leaves() also dropped every tab whose view type is "empty", which is exactly
# what `t` (newLeaf) creates -- so `x` could not close the tab `t` had just
# made, and J/K could not cycle past it. Independent of the walk bug above.
OLD_LEAVES = (
    't.filter(e=>e.getRoot()===this.app.workspace.rootSplit'
    '&&e.view.getViewType()!=="empty")'
)
NEW_LEAVES = 't.filter(e=>e.getRoot()===this.app.workspace.rootSplit)'

# --- 12. ask the workspace which leaf is active, don't infer it from CSS ---
# The DOM probe stays as a fallback, but workspace.activeLeaf is the value
# Obsidian itself sets the mod-active class from, so consult it first.
OLD_CURLEAF = (
    'currentLeaf(){return this.leaves().find('
    't=>!!t.view.containerEl.closest(".workspace-leaf.mod-active"))}'
)
NEW_CURLEAF = (
    'currentLeaf(){let t=this.leaves(),e=this.app.workspace.activeLeaf;'
    'return e&&t.indexOf(e)>=0?e:'
    't.find(i=>!!i.view.containerEl.closest(".workspace-leaf.mod-active"))}'
)


# --- 9. drop the rule that dims the editor cursor --------------------------
# The plugin faded .cm-cursorLayer to .45 while it owned normal mode. It no
# longer owns the editor, so the dimming is just wrong. It has to be REMOVED,
# not overridden: CodeMirror blinks the cursor with an animation on this very
# property (@keyframes cm-blink -> 50% { opacity: 0 }), and an !important
# override would beat the animation and freeze the cursor solid.
OLD_DIM = 'body[data-vimium-mode="normal"] .cm-cursorLayer { opacity: .45; }'
NEW_DIM = ('/* removed by apply-local-patches.py: dimmed the editor cursor, and the plugin\n'
           '   no longer manages the editor. Do not re-add as an !important override --\n'
           '   that would override CodeMirror\'s cm-blink animation and stop the blink. */')

CSS_PATCH = """
/* Local patch: reveal hover-only controls while f-hints are on screen.
   Obsidian hides the code-block copy button with
     .markdown-rendered pre:not(:hover) > button.copy-code-button { display: none }
   and the hint collector discards anything computing to display:none or opacity:0,
   so `f` could never label it. showHints() adds this class and clearHints()
   removes it, so the buttons show only while hints are up.
   Add selectors here if other hover-only controls need hinting. */
body.vimium-reveal-hover .markdown-rendered pre:not(:hover) > button.copy-code-button {
  display: block !important;
}
body.vimium-reveal-hover .edit-block-button {
  opacity: 1 !important;
}
"""

EDITS = [
    ("scroll animator", OLD_SCROLL, NEW_SCROLL),
    ("gg cancel", OLD_TOP, NEW_TOP),
    ("G cancel", OLD_BOT, NEW_BOT),
    ("key dispatch", OLD_DISPATCH, NEW_DISPATCH),
    ("keyup listener", OLD_REG, NEW_REG),
    ("hint reveal on", OLD_SHOW, NEW_SHOW),
    ("hint reveal off", OLD_CLEAR, NEW_CLEAR),
    ("empty-hint guard", OLD_EMPTY, NEW_EMPTY),
    ("editor guard fn", OLD_GUARD_FN, NEW_GUARD_FN),
    ("editor guard call", OLD_GUARD_CALL, NEW_GUARD_CALL),
    ("setting default", OLD_DEFAULTS, NEW_DEFAULTS),
    ("setting load", OLD_LOAD, NEW_LOAD),
    ("setting toggle", OLD_TAB, NEW_TAB),
    ("d/u fast scroll", OLD_HALFPAGE, NEW_HALFPAGE),
    ("help text", OLD_HELP, NEW_HELP),
    ("leaf walk aborts early", OLD_ITER, NEW_ITER),
    ("empty tabs count", OLD_LEAVES, NEW_LEAVES),
    ("current leaf", OLD_CURLEAF, NEW_CURLEAF),
]

CSS_EDITS = [
    ("cursor dim removal", OLD_DIM, NEW_DIM),
]


def main() -> int:
    src = MAIN.read_text()
    if "__VN_SCROLL_MAX_VELOCITY" in src:
        print("main.js already patched; nothing to do.")
        return 0

    # Match and build both files completely before writing either one, so an
    # abort can never leave main.js patched against an unpatched styles.css.
    css = CSS.read_text()
    for label, edits, text in (("", EDITS, src), ("css ", CSS_EDITS, css)):
        for name, old, _new in edits:
            found = text.count(old)
            if found != 1:
                print(f"ABORT: {label}'{name}' matched {found} times, expected 1.")
                print("Upstream changed shape -- the patch needs rewriting, not forcing.")
                return 1

    # Apply one at a time and insist each one bites. Anchors were counted against
    # the untouched text above, so an earlier edit that happened to overlap a
    # later anchor would otherwise turn it into a silent no-op.
    for name, old, new in EDITS:
        src, before = src.replace(old, new, 1), src
        if src == before:
            print(f"ABORT: '{name}' no longer matched after earlier edits.")
            return 1
    for name, old, new in CSS_EDITS:
        css, before = css.replace(old, new, 1), css
        if css == before:
            print(f"ABORT: css '{name}' no longer matched after earlier edits.")
            return 1
    if "vimium-reveal-hover" not in css:
        css += CSS_PATCH

    if not MAIN.with_suffix(".js.orig").exists():
        MAIN.with_suffix(".js.orig").write_text(MAIN.read_text())
    MAIN.write_text(HEADER + src)
    CSS.write_text(css)

    print(f"Patched {len(EDITS)} sites in main.js, {len(CSS_EDITS)} in styles.css.")
    print('Reload Obsidian: Ctrl+P -> "Reload app without saving".')
    return 0


if __name__ == "__main__":
    sys.exit(main())
