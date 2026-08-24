'use strict';

const obsidian = require('obsidian');

/* ------------------------------------------------------------------ *
 *  Vim Display Line Fix
 *
 *  THE SYMPTOM
 *  Spam `k` (or `j`) in a note and the cursor stops dead somewhere in
 *  the middle of the note. It is not at the top, there is plenty of
 *  text above it, and every further `k` does nothing. Press almost any
 *  other key and it comes unstuck, then keeps going.
 *
 *  WHY IT HAPPENS
 *  `.obsidian.vimrc` maps j/k to gj/gk so movement follows *display*
 *  lines -- what a line looks like on screen -- instead of jumping a
 *  whole wrapped paragraph at a time. gj/gk are a different motion
 *  internally, and the two are not equally careful:
 *
 *    k  -> moveByLines         does arithmetic: line = cur.line - 1,
 *                              then returns new Pos(line, ch). It asks
 *                              the layout engine for advice, but only
 *                              to jump *further* past an embed. It
 *                              cannot fail to move.
 *
 *    gk -> moveByDisplayLines  measures pixels. It asks CodeMirror
 *                              "what is at x = <goal column>,
 *                              y = <a bit above the cursor>" and
 *                              returns that, whatever it is -- with no
 *                              check that it actually moved and no
 *                              fallback if it did not.
 *
 *  When that pixel probe cannot resolve a target it returns the
 *  position it started from. gk hands that straight back and the
 *  cursor stands still. It happens around anything whose box is not a
 *  normal line height -- a big heading (the base font here is 30px, so
 *  headings are huge), an embed, an image, a table, a line carrying an
 *  absolutely-positioned span like the `.ts` timestamps -- and during
 *  fast key repeat, when the scroll position has not settled yet.
 *
 *  This is an Obsidian bug, open and unfixed since 2022:
 *  forum.obsidian.md/t/31417 -- still present in 1.13.7.
 *
 *  The "any other key unsticks it" part is the giveaway. gk keeps a
 *  sticky goal column, vim.lastHSPos, captured on the first press of a
 *  run of vertical motions and reused for every press after it. Any
 *  non-vertical motion resets it, so the next gk measures from scratch
 *  and works again.
 *
 *  THE FIX
 *  Wrap the motion. Run Obsidian's own gj/gk first, so behaviour is
 *  unchanged whenever it works -- which is nearly always. If it comes
 *  back with the cursor exactly where it started, and we are not
 *  genuinely at the top or bottom of the note, fall through to
 *  moveByLines, the arithmetic one, which always moves.
 *
 *  Worst case you travel one logical line instead of one display line,
 *  once, at the spot that used to swallow the keypress.
 *
 *  WHY A PLUGIN AND NOT A VIMRC LINE
 *  CodeMirror's vim has no expression mappings, so a vimrc cannot say
 *  "gk, and if that did nothing then k". The Vimrc Support plugin's
 *  `jscommand` could, but it recompiles the JS with `new Function` on
 *  every single invocation, and this is a key you hold down.
 *  Vim.defineMotion installs the fix once at startup instead.
 *
 *  WHAT IT TOUCHES
 *  gj and gk, and nothing else. Because the patch is on gj/gk rather
 *  than on j/k, `.obsidian.vimrc` needs no change -- its `nmap j gj`
 *  and `vmap k gk` resolve through this -- and operator-pending `dgj`
 *  is covered too.
 * ------------------------------------------------------------------ */

const MOTION_NAME = 'safeMoveByDisplayLines';

/* Obsidian's vim engine is created at module load and parked on the
 * window, the same handle the Vimrc Support plugin reaches for. */
function getVim() {
  return window.CodeMirrorAdapter && window.CodeMirrorAdapter.Vim;
}

function safeMoveByDisplayLines(cm, head, motionArgs, vim) {
  /* Motions are invoked as motions[name](...), so `this` is the motion
   * table itself -- which is how we get at the originals. */
  const motions = this;
  const original = motions.moveByDisplayLines;
  const byLines = motions.moveByLines;

  /* Nothing to wrap -- a future Obsidian could rename these. Bail out
   * to whatever still exists rather than throwing on every keypress. */
  if (typeof original !== 'function') {
    return typeof byLines === 'function'
      ? byLines.call(motions, cm, head, motionArgs, vim)
      : undefined;
  }

  /* The original decides whether to keep the sticky goal column by
   * comparing vim.lastMotion against the vertical motions it knows
   * about. It has never heard of this wrapper, so a run of gk would
   * look like a run of unrelated motions and reset the column on every
   * press -- you would lose your place moving up past a short line.
   * Show it the name it expects for the duration of the call. */
  const prev = vim.lastMotion;
  if (prev === motions[MOTION_NAME]) {
    vim.lastMotion = original;
  }

  try {
    let res;
    try {
      res = original.call(motions, cm, head, motionArgs, vim);
    } catch (e) {
      /* A throw from the pixel probe is the same failure as a
       * non-answer; treat it the same way. */
      res = null;
    }

    /* Moved at all? A gk inside one wrapped paragraph keeps the same
     * .line and only changes .ch, so both have to be compared. */
    if (res && (res.line !== head.line || res.ch !== head.ch)) {
      return res;
    }

    /* Standing still at the first or last line of the note is the
     * correct answer, not the bug. This also preserves Obsidian's
     * "k at the top hops up into the Properties panel", which
     * deliberately reports no cursor movement. */
    const atEdge = motionArgs.forward
      ? head.line >= cm.lastLine()
      : head.line <= cm.firstLine();
    if (atEdge) {
      return res;
    }

    /* Stuck. Move by a real line instead. */
    if (typeof byLines !== 'function') {
      return res;
    }
    return byLines.call(motions, cm, head, motionArgs, vim);
  } finally {
    vim.lastMotion = prev;
  }
}

class VimDisplayLineFix extends obsidian.Plugin {
  onload() {
    /* Vim.mapCommand unshifts onto the front of the keymap, so the
     * entry installed last is the one that wins. Installing on layout
     * ready keeps that ordering predictable and makes sure the engine
     * exists. */
    this.app.workspace.onLayoutReady(() => this.install());

    this.addCommand({
      id: 'status',
      name: 'Show status',
      callback: () => {
        const vim = getVim();
        new obsidian.Notice(
          this.installed
            ? 'Vim Display Line Fix: installed, gj/gk are patched.'
            : 'Vim Display Line Fix: NOT installed -- ' +
              (vim ? 'install failed, see console.' : 'vim engine not found.'),
          6000
        );
      },
    });
  }

  install() {
    const vim = getVim();
    if (!vim || typeof vim.defineMotion !== 'function' ||
        typeof vim.mapCommand !== 'function') {
      console.error('[vim-display-line-fix] Obsidian vim API not found; ' +
                    'gj/gk left as they were.');
      return;
    }

    vim.defineMotion(MOTION_NAME, safeMoveByDisplayLines);
    vim.mapCommand('gj', 'motion', MOTION_NAME, { forward: true });
    vim.mapCommand('gk', 'motion', MOTION_NAME, { forward: false });

    this.installed = true;
    console.log('[vim-display-line-fix] gj/gk patched with a ' +
                'logical-line fallback.');
  }

  /* Deliberately no onunload cleanup. Obsidian's vim keymap is a plain
   * array with no public "unmap this entry" call, and the wrapper
   * delegates to the original, so leaving it in place after a disable
   * is harmless. Restart Obsidian to be rid of it. */
}

module.exports = VimDisplayLineFix;
