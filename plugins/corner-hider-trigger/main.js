'use strict';

const obsidian = require('obsidian');

/* ------------------------------------------------------------------ *
 *  Corner Hider Trigger
 *
 *  When the cursor reaches a hot spot on the edge of the Obsidian
 *  window, run a sequence of commands. When the window is maximized its
 *  edges line up with the screen edges, so this behaves like a classic
 *  "hot corner" / "hot edge".
 *
 *  Tweak the CONFIG block below to change the spot, sensitivity, or
 *  which commands fire.
 * ------------------------------------------------------------------ */

const CONFIG = {
  // Where the hot spot is. One of:
  //   Corners:      'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'
  //   Edge middles: 'left-center'  | 'right-center' | 'top-center' | 'bottom-center'
  spot: 'left-center',

  // How close to the edge (in px) counts as "touching" it.
  threshold: 8,

  // For edge-middle spots only: length (px) of the active band along the
  // edge, centered on the middle. e.g. 200 => middle 200px of the edge.
  // Ignored for corner spots.
  edgeSpan: 200,

  // Extra distance you must pull back out before it can fire again
  // (hysteresis, so a single hover fires exactly once).
  releaseMargin: 24,

  // Minimum gap between activations, in ms.
  cooldownMs: 400,

  // Commands to run, in order. These are the two your Alt+Shift+W /
  // Alt+Shift+E hotkeys are bound to.
  commands: [
    'app:toggle-left-sidebar',
    'obsidian-hider:toggle-hider-everything',
  ],

  // Diagnostics: show a Notice on load and on each fire. Turn these
  // off once everything works.
  noticeOnLoad: true,
  noticeOnFire: true,
};

module.exports = class CornerHiderTrigger extends obsidian.Plugin {
  onload() {
    this.armed = true;
    this.lastFire = 0;

    this.registerDomEvent(window, 'mousemove', (e) => this.onMove(e), true);
    this.registerDomEvent(window, 'pointermove', (e) => this.onMove(e), true);

    this.addCommand({
      id: 'fire-now',
      name: 'Fire now (test the corner action)',
      callback: () => this.fire('manual'),
    });

    console.log('[corner-hider-trigger] loaded; spot=' + CONFIG.spot +
      ' threshold=' + CONFIG.threshold);
    if (CONFIG.noticeOnLoad) {
      new obsidian.Notice('Corner Hider Trigger loaded (' + CONFIG.spot + ')');
    }
  }

  /*
   * Return { perp, along } for the cursor relative to the hot spot:
   *   perp  = distance from the target edge/corner (0 = on the edge)
   *   along = distance from the center of the band along that edge, or
   *           0 for corners (corners have no "along" tolerance)
   */
  measure(x, y) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const cx = w / 2;
    const cy = h / 2;
    switch (CONFIG.spot) {
      // Edge middles: perp = distance to the edge, along = offset from center.
      case 'left-center':   return { perp: x,         along: Math.abs(y - cy) };
      case 'right-center':  return { perp: w - 1 - x, along: Math.abs(y - cy) };
      case 'top-center':    return { perp: y,         along: Math.abs(x - cx) };
      case 'bottom-center': return { perp: h - 1 - y, along: Math.abs(x - cx) };
      // Corners: use the max of both axes as perp, no along tolerance.
      case 'bottom-left':   return { perp: Math.max(x,         h - 1 - y), along: 0 };
      case 'top-right':     return { perp: Math.max(w - 1 - x, y),         along: 0 };
      case 'top-left':      return { perp: Math.max(x,         y),         along: 0 };
      case 'bottom-right':
      default:              return { perp: Math.max(w - 1 - x, h - 1 - y), along: 0 };
    }
  }

  onMove(e) {
    const { perp, along } = this.measure(e.clientX, e.clientY);
    const halfSpan = CONFIG.edgeSpan / 2;

    const inHot  = perp <= CONFIG.threshold && along <= halfSpan;
    const farOut = perp > CONFIG.threshold + CONFIG.releaseMargin ||
                   along > halfSpan + CONFIG.releaseMargin;

    if (inHot) {
      if (this.armed) {
        this.armed = false;
        const now = Date.now();
        if (now - this.lastFire >= CONFIG.cooldownMs) {
          this.lastFire = now;
          this.fire('spot');
        }
      }
    } else if (farOut) {
      this.armed = true; // moved away far enough: re-arm
    }
  }

  fire(source) {
    console.log('[corner-hider-trigger] fire (' + source + ')');
    if (CONFIG.noticeOnFire) {
      new obsidian.Notice('Corner Hider fired (' + source + ')');
    }
    for (const id of CONFIG.commands) {
      const ok = this.app.commands.executeCommandById(id);
      if (!ok) {
        console.warn('[corner-hider-trigger] command not found or failed: ' + id);
      }
    }
  }
};
