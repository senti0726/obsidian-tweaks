'use strict';

const obsidian = require('obsidian');

/* ------------------------------------------------------------------ *
 *  Mobile Key Row
 *
 *  A Termux-style extra-key row that sits just above the on-screen
 *  keyboard. Gboard stays the default keyboard; this only adds the
 *  keys Gboard refuses to send -- above all Esc, without which vim
 *  mode on Android is unusable.
 *
 *  HOW A KEY GETS THROUGH
 *  ----------------------
 *  Obsidian's editor is CodeMirror 6, and CM6 decides what a keypress
 *  means by reading `event.key` / `event.keyCode` off the event object.
 *  It never checks `isTrusted`, so a hand-built KeyboardEvent works
 *  exactly like a real one -- that is the whole trick. Obsidian's own
 *  hotkey manager listens on `document`, so a synthetic event that
 *  bubbles also fires Obsidian commands (Ctrl+P and friends).
 *
 *  If nothing consumes the key (`defaultPrevented` stays false) and the
 *  key is a printable character, we insert it ourselves -- synthetic
 *  events never produce the browser's default text insertion.
 *
 *  STICKY MODIFIERS, AND WHY THEY NEED TWO CODE PATHS
 *  --------------------------------------------------
 *  Tap Ctrl, then tap a key: the modifier is applied. Tapping cycles
 *  off -> one-shot -> locked -> off, like Termux.
 *
 *  Applying a modifier to a key from THIS row is easy; we build the
 *  event. Applying it to a key from Gboard is not, because Gboard does
 *  not send honest keydowns for letters -- it sends `keyCode 229` /
 *  composition and the real character only shows up in `beforeinput`.
 *  So there are two interceptors, both capture-phase on `document`:
 *
 *    keydown     -- for keys Gboard reports properly (arrows, Enter,
 *                   Backspace). Cancel it, resend it with modifiers.
 *    beforeinput -- for plain letters. Cancel the insertion, and send
 *                   a synthetic keydown for that character instead.
 *
 *  The beforeinput path is the fragile one (Android IMEs do not always
 *  honour a cancelled composition), which is why it has its own
 *  setting: "Apply modifiers to letters typed on Gboard".
 *
 *  POSITIONING
 *  -----------
 *  `visualViewport` gives the keyboard's height in the case where the
 *  WebView pans instead of resizing; when it resizes, the number comes
 *  out 0 and plain `bottom: 0` is already correct. Both cases use the
 *  same formula. Obsidian's own mobile toolbar, if enabled, is measured
 *  and stacked under us.
 * ------------------------------------------------------------------ */

const { Plugin, PluginSettingTab, Setting, Platform } = obsidian;

/* ---------- key tables ------------------------------------------- */

/* Written the way you would type them; the value is the DOM `key`. */
const KEY_ALIASES = {
  esc: 'Escape', escape: 'Escape',
  tab: 'Tab',
  cr: 'Enter', ret: 'Enter', enter: 'Enter',
  bs: 'Backspace', backspace: 'Backspace',
  del: 'Delete', delete: 'Delete',
  space: ' ', spc: ' ',
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
  home: 'Home', end: 'End',
  pgup: 'PageUp', pageup: 'PageUp',
  pgdn: 'PageDown', pagedown: 'PageDown',
  ins: 'Insert', insert: 'Insert',
};

/* Legacy keyCode. CM6 falls back to this whenever `key` looks unusable,
 * so it is worth filling in even though the property is deprecated. */
const KEY_CODES = {
  Escape: 27, Tab: 9, Enter: 13, Backspace: 8, Delete: 46, Insert: 45,
  ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
  Home: 36, End: 35, PageUp: 33, PageDown: 34,
};

const PUNCT_CODES = {
  ';': 186, '=': 187, ',': 188, '-': 189, '.': 190, '/': 191,
  '`': 192, '[': 219, '\\': 220, ']': 221, "'": 222,
};

/* Shifted punctuation back to its unshifted key, for the keyCode lookup. */
const UNSHIFT = {
  ':': ';', '+': '=', '<': ',', '_': '-', '>': '.', '?': '/',
  '~': '`', '{': '[', '|': '\\', '}': ']', '"': "'",
};

/* What the button says, when the spec does not say it itself. */
const KEY_LABELS = {
  Escape: 'esc', Tab: 'tab', Enter: '⏎', Backspace: '⌫',
  Delete: 'del', Insert: 'ins', ' ': '␣',
  ArrowLeft: '←', ArrowDown: '↓', ArrowUp: '↑', ArrowRight: '→',
  Home: 'home', End: 'end', PageUp: 'pgup', PageDown: 'pgdn',
};

/* Purely cosmetic grouping, so the row reads as clusters at a glance
 * instead of a wall of identical buttons. Drives the `mkr-role-*` class. */
const NAV_KEYS = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'Home', 'End', 'PageUp', 'PageDown',
]);
const EDIT_KEYS = new Set(['Tab', 'Enter', 'Backspace', 'Delete', 'Insert']);

function roleFor(spec) {
  if (spec.type === 'mod') return 'mod';
  if (spec.type === 'cmd') return 'cmd';
  if (spec.key === 'Escape') return 'esc';
  if (NAV_KEYS.has(spec.key)) return 'nav';
  if (EDIT_KEYS.has(spec.key)) return 'edit';
  return 'char';
}

const MODIFIERS = { ctrl: 'Control', shift: 'Shift', alt: 'Alt', meta: 'Meta' };
const MOD_ALIASES = {
  ctrl: 'ctrl', control: 'ctrl', ctl: 'ctrl',
  shift: 'shift', shft: 'shift',
  alt: 'alt', opt: 'alt', option: 'alt',
  meta: 'meta', cmd: 'meta', super: 'meta', win: 'meta',
};

/* ---------- settings --------------------------------------------- */

/* One key per line. `--` on its own line starts another row. */
const DEFAULT_KEYS = [
  'Esc',
  'Ctrl',
  'Shift',
  'Alt',
  'Tab',
  'Left',
  'Down',
  'Up',
  'Right',
  ':',
  '/',
  'Home',
  'End',
].join('\n');

const DEFAULT_SETTINGS = {
  keys: DEFAULT_KEYS,
  showOnDesktop: false,
  alwaysShow: false,
  interceptTyping: true,
  keepColumnOnEscape: true,
  padEditor: true,
  haptics: true,
  keyHeight: 40,
  fontSize: 14,
  bottomOffset: 0,
  aboveMobileToolbar: true,
};

/* ---------- spec parsing ------------------------------------------ *
 *
 *  A line is:            [label=]spec
 *  and a spec is one of: Ctrl | Shift | Alt | Meta      (sticky modifier)
 *                        cmd:<obsidian-command-id>      (run a command)
 *                        [C-][S-][A-][M-]<key>          (send a key)
 *
 *  Examples:  Esc   C-p   S-Tab   :   ⌥=A-x   cmd:editor:toggle-bold
 * ------------------------------------------------------------------ */
function parseKeyLine(line) {
  let raw = line.trim();
  if (!raw || raw.startsWith('#') || raw.startsWith('"')) return null;

  /* `label=spec`, but only when the `=` is not itself the key. */
  let label = null;
  const eq = raw.indexOf('=');
  if (eq > 0 && eq < raw.length - 1) {
    label = raw.slice(0, eq).trim();
    raw = raw.slice(eq + 1).trim();
  }

  const mod = MOD_ALIASES[raw.toLowerCase()];
  if (mod) return { type: 'mod', mod, label: label || raw.toLowerCase() };

  if (raw.toLowerCase().startsWith('cmd:')) {
    const id = raw.slice(4).trim();
    return { type: 'cmd', command: id, label: label || id.split(':').pop() };
  }

  /* Modifier prefixes. Only strip one when something follows it, so a
   * bare `-` or a literal `S` still parses as itself. */
  const spec = { type: 'key', ctrl: false, shift: false, alt: false, meta: false };
  let prefix = '';
  for (;;) {
    const m = /^([CSAMD])-(.+)$/.exec(raw);
    if (!m) break;
    const c = m[1];
    if (c === 'C') { spec.ctrl = true; prefix += '^'; }
    else if (c === 'S') { spec.shift = true; prefix += '⇧'; }
    else if (c === 'A') { spec.alt = true; prefix += '⌥'; }
    else { spec.meta = true; prefix += '⌘'; }
    raw = m[2];
  }

  spec.key = KEY_ALIASES[raw.toLowerCase()] || raw;
  spec.label = label || prefix + (KEY_LABELS[spec.key] || spec.key);
  return spec;
}

function parseRows(text) {
  const rows = [[]];
  for (const line of String(text || '').split('\n')) {
    if (line.trim() === '--') { rows.push([]); continue; }
    const key = parseKeyLine(line);
    if (key) rows[rows.length - 1].push(key);
  }
  return rows.filter((r) => r.length);
}

/* ---------- event construction ------------------------------------ */

function keyCodeFor(key) {
  if (KEY_CODES[key] != null) return KEY_CODES[key];
  if (key.length !== 1) return 0;
  const upper = key.toUpperCase();
  const code = upper.charCodeAt(0);
  if ((code >= 65 && code <= 90) || (code >= 48 && code <= 57)) return code;
  return PUNCT_CODES[key] || PUNCT_CODES[UNSHIFT[key]] || 0;
}

function domCodeFor(key) {
  if (key.length === 1) {
    const upper = key.toUpperCase();
    if (upper >= 'A' && upper <= 'Z') return 'Key' + upper;
    if (key >= '0' && key <= '9') return 'Digit' + key;
    return '';
  }
  return key;
}

/* ------------------------------------------------------------------ */

class MobileKeyRowPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());

    /* off | one-shot | locked, per modifier. */
    this.mods = { ctrl: 0, shift: 0, alt: 0, meta: 0 };
    this.enabled = true;
    this.buttons = [];
    this.raf = null;
    this.lastLift = null;

    this.addSettingTab(new MobileKeyRowSettingTab(this.app, this));

    this.addCommand({
      id: 'toggle-key-row',
      name: 'Toggle key row',
      callback: () => {
        this.enabled = !this.enabled;
        this.updateVisibility();
      },
    });

    this.addCommand({
      id: 'clear-modifiers',
      name: 'Clear sticky modifiers',
      callback: () => this.clearMods(),
    });

    /* Registered once, for the life of the plugin. `build()` runs again
     * after every settings change, so anything registered in there would
     * pile up a fresh listener each time. Every handler no-ops while
     * `this.bar` is null. Capture phase, so we see Gboard's events before
     * CodeMirror does. */
    this.registerDomEvent(document, 'keydown', this.onDocumentKeydown.bind(this), true);
    this.registerDomEvent(document, 'beforeinput', this.onBeforeInput.bind(this), true);
    this.registerDomEvent(document, 'focusin', () => this.updateVisibility());
    this.registerDomEvent(document, 'focusout', () =>
      window.setTimeout(() => this.updateVisibility(), 0)
    );
    this.registerDomEvent(window, 'resize', () => this.reposition());
    if (window.visualViewport) {
      this.registerDomEvent(window.visualViewport, 'resize', () => this.reposition());
      this.registerDomEvent(window.visualViewport, 'scroll', () => this.reposition());
    }
    this.registerEvent(
      this.app.workspace.on('active-leaf-change', () => this.updateVisibility())
    );

    this.app.workspace.onLayoutReady(() => this.build());
  }

  onunload() {
    this.teardown();
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.build();
  }

  /* ---------- lifecycle ------------------------------------------- */

  teardown() {
    this.stopTracking();
    if (this.bar) this.bar.remove();
    this.bar = null;
    this.buttons = [];
    this.lastLift = null;
    document.body.classList.remove('mkr-on');
    document.body.style.removeProperty('--mkr-total-height');
  }

  build() {
    this.teardown();
    if (!Platform.isMobile && !this.settings.showOnDesktop) return;

    const rows = parseRows(this.settings.keys);
    if (!rows.length) return;

    const bar = document.createElement('div');
    bar.className = 'mkr-bar';
    bar.style.setProperty('--mkr-key-height', this.settings.keyHeight + 'px');
    bar.style.setProperty('--mkr-font-size', this.settings.fontSize + 'px');

    for (const row of rows) {
      const rowEl = document.createElement('div');
      rowEl.className = 'mkr-row';
      for (const spec of row) rowEl.appendChild(this.makeButton(spec));
      bar.appendChild(rowEl);
    }

    document.body.appendChild(bar);
    this.bar = bar;

    document.body.style.setProperty(
      '--mkr-total-height',
      rows.length * this.settings.keyHeight + 8 + 'px'
    );

    this.syncModStyles();
    this.updateVisibility();
  }

  makeButton(spec) {
    const el = document.createElement('div');
    el.className = 'mkr-key';
    el.setAttr('role', 'button');
    el.textContent = spec.label;
    el.addClass('mkr-role-' + roleFor(spec));
    if (spec.type === 'mod') el.addClass('mkr-key-mod');
    if (spec.label.length > 2) el.addClass('mkr-key-wide');

    /* The single most important line in the plugin: cancelling the
     * pointer sequence keeps focus (and therefore Gboard, and the
     * cursor position) exactly where it was. */
    const hold = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    el.addEventListener('pointerdown', (e) => {
      hold(e);
      el.addClass('is-pressed');
    });
    el.addEventListener('touchstart', hold, { passive: false });
    el.addEventListener('mousedown', hold);
    el.addEventListener('pointerup', (e) => {
      hold(e);
      el.removeClass('is-pressed');
      this.press(spec);
    });
    el.addEventListener('pointercancel', () => el.removeClass('is-pressed'));
    el.addEventListener('pointerleave', () => el.removeClass('is-pressed'));

    this.buttons.push({ spec, el });
    return el;
  }

  /* ---------- sticky modifier state -------------------------------- */

  anyModPending() {
    return this.mods.ctrl || this.mods.shift || this.mods.alt || this.mods.meta;
  }

  /* Read the modifiers, then drop the one-shot ones. Locked ones stay. */
  consumeMods() {
    const out = {
      ctrl: this.mods.ctrl > 0,
      shift: this.mods.shift > 0,
      alt: this.mods.alt > 0,
      meta: this.mods.meta > 0,
    };
    let changed = false;
    for (const name of Object.keys(this.mods)) {
      if (this.mods[name] === 1) {
        this.mods[name] = 0;
        changed = true;
      }
    }
    if (changed) this.syncModStyles();
    return out;
  }

  clearMods() {
    for (const name of Object.keys(this.mods)) this.mods[name] = 0;
    this.syncModStyles();
  }

  syncModStyles() {
    for (const btn of this.buttons) {
      if (btn.spec.type !== 'mod') continue;
      const state = this.mods[btn.spec.mod];
      btn.el.toggleClass('is-armed', state === 1);
      btn.el.toggleClass('is-locked', state === 2);
    }
  }

  /* ---------- pressing a key on the row ---------------------------- */

  press(spec) {
    if (this.settings.haptics && navigator.vibrate) {
      try { navigator.vibrate(8); } catch (e) { /* not all devices allow it */ }
    }

    if (spec.type === 'mod') {
      this.mods[spec.mod] = (this.mods[spec.mod] + 1) % 3;
      this.syncModStyles();
      return;
    }

    if (spec.type === 'cmd') {
      this.app.commands.executeCommandById(spec.command);
      return;
    }

    const mods = this.consumeMods();
    const send = {
      key: spec.key,
      ctrl: spec.ctrl || mods.ctrl,
      shift: spec.shift || mods.shift,
      alt: spec.alt || mods.alt,
      meta: spec.meta || mods.meta,
    };

    const bare = !send.ctrl && !send.shift && !send.alt && !send.meta;
    if (send.key === 'Escape' && bare && this.settings.keepColumnOnEscape) {
      this.sendEscapeKeepingColumn(send);
      return;
    }

    this.sendKey(send);
  }

  /* Vim moves the cursor one character left when you leave insert mode,
   * so that it sits ON the last character typed rather than past it.
   * That is genuine vim behaviour -- `jj` on the desktop does it too --
   * but on a phone it costs a keypress to undo every single time.
   *
   * Rather than try to detect insert mode (which would mean guessing at
   * an internal CodeMirror class name), watch for the effect itself:
   * remember the column, and if Escape moved it exactly one left on the
   * same line, put it back. Anything else -- a no-op Escape in normal
   * mode, Escape closing a popover, a multi-line change -- fails the
   * test and is left alone. */
  sendEscapeKeepingColumn(send) {
    const active = this.app.workspace.activeEditor;
    const editor = active && active.editor;

    if (!editor || editor.somethingSelected()) {
      this.sendKey(send);
      return;
    }

    const before = editor.getCursor('head');
    this.sendKey(send);

    const restore = () => {
      const after = editor.getCursor('head');
      if (after.line !== before.line || after.ch !== before.ch - 1) return false;
      editor.setCursor(before);
      return true;
    };

    /* CodeMirror usually applies the change synchronously; the frame
     * later is a fallback for when it does not. */
    if (!restore()) window.requestAnimationFrame(restore);
  }

  /* ---------- intercepting Gboard ---------------------------------- */

  onDocumentKeydown(evt) {
    if (evt.mkrSynthetic) return;
    if (!this.bar || !this.enabled || !this.anyModPending()) return;
    /* An IME in flight reports keyCode 229 and a useless `key`; those
     * are handled by the beforeinput path instead. */
    if (evt.isComposing || evt.keyCode === 229) return;
    const key = evt.key;
    if (!key || key === 'Unidentified') return;
    if (key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta') return;

    evt.preventDefault();
    evt.stopImmediatePropagation();
    const mods = this.consumeMods();
    this.sendKey({
      key,
      ctrl: mods.ctrl || evt.ctrlKey,
      shift: mods.shift || evt.shiftKey,
      alt: mods.alt || evt.altKey,
      meta: mods.meta || evt.metaKey,
    });
  }

  onBeforeInput(evt) {
    if (!this.bar || !this.enabled || !this.settings.interceptTyping) return;
    if (!this.anyModPending()) return;
    if (evt.inputType !== 'insertText' && evt.inputType !== 'insertCompositionText') return;
    const data = evt.data;
    if (!data || data.length !== 1) return;

    evt.preventDefault();
    evt.stopImmediatePropagation();
    const mods = this.consumeMods();
    this.sendKey({
      key: mods.shift ? data.toUpperCase() : data,
      ctrl: mods.ctrl,
      shift: mods.shift,
      alt: mods.alt,
      meta: mods.meta,
    });
  }

  /* ---------- sending a key ---------------------------------------- */

  keyTarget() {
    const active = document.activeElement;
    if (active && active !== document.body) return active;
    const cm = document.querySelector('.workspace-leaf.mod-active .cm-content');
    return cm || document.body;
  }

  sendKey(spec) {
    const target = this.keyTarget();
    const code = keyCodeFor(spec.key);
    const init = {
      key: spec.key,
      code: domCodeFor(spec.key),
      /* Chromium honours these two in the init dict even though they
       * are read-only on the instance. Android WebView is Chromium. */
      keyCode: code,
      which: code,
      ctrlKey: !!spec.ctrl,
      shiftKey: !!spec.shift,
      altKey: !!spec.alt,
      metaKey: !!spec.meta,
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
    };

    const down = new KeyboardEvent('keydown', init);
    down.mkrSynthetic = true;
    const delivered = target.dispatchEvent(down);

    /* Nothing claimed it, so no editor inserted anything either --
     * synthetic events do not carry the browser's default action. */
    if (delivered && !down.defaultPrevented) {
      this.insertLiteral(spec, target);
    }

    const up = new KeyboardEvent('keyup', init);
    up.mkrSynthetic = true;
    target.dispatchEvent(up);
  }

  insertLiteral(spec, target) {
    if (spec.ctrl || spec.meta || spec.alt) return;
    if (spec.key.length !== 1) return;

    const editor = this.app.workspace.activeEditor && this.app.workspace.activeEditor.editor;
    if (editor && editor.hasFocus && editor.hasFocus()) {
      editor.replaceSelection(spec.key);
      return;
    }

    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      const start = target.selectionStart ?? target.value.length;
      const end = target.selectionEnd ?? start;
      target.value = target.value.slice(0, start) + spec.key + target.value.slice(end);
      target.selectionStart = target.selectionEnd = start + spec.key.length;
      target.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }

    if (target.isContentEditable) {
      document.execCommand('insertText', false, spec.key);
    }
  }

  /* ---------- placement -------------------------------------------- */

  isEditingTarget() {
    const el = document.activeElement;
    if (!el || el === document.body) return false;
    if (el.isContentEditable) return true;
    return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
  }

  updateVisibility() {
    if (!this.bar) return;
    const show = this.enabled && (this.settings.alwaysShow || this.isEditingTarget());
    this.bar.toggleClass('is-visible', show);
    document.body.toggleClass('mkr-on', show && this.settings.padEditor);
    if (!show) {
      this.clearMods();
      this.stopTracking();
    } else {
      this.reposition();
      this.startTracking();
    }
  }

  /* How far above the bottom of the layout viewport the bar's bottom
   * edge belongs, in px.
   *
   * Obsidian's Android WebView does NOT shrink when the keyboard opens
   * -- `window.innerHeight` and `visualViewport.height` both stay at the
   * full screen height, which is why bare `bottom: 0` ends up behind the
   * keyboard. Obsidian lifts its own toolbar by some internal mechanism,
   * so instead of trying to work out which one, we measure where that
   * toolbar actually ended up and sit on top of it. Measuring the result
   * is correct no matter how the result was produced.
   *
   * The fallbacks below matter when the mobile toolbar is turned off. */
  computeLift() {
    if (this.settings.aboveMobileToolbar) {
      const toolbar = document.querySelector('.mobile-toolbar');
      if (toolbar && toolbar.offsetParent !== null) {
        const rect = toolbar.getBoundingClientRect();
        if (rect.height > 0) {
          return Math.max(0, Math.round(window.innerHeight - rect.top));
        }
      }
    }

    /* No toolbar: if Obsidian shrank its own container for the keyboard,
     * the gap below it is the keyboard. */
    const container = document.querySelector('.app-container');
    if (container) {
      const rect = container.getBoundingClientRect();
      const gap = Math.round(window.innerHeight - rect.bottom);
      if (gap > 0) return gap;
    }

    /* Last resort, and the one that works on a WebView that does resize. */
    const vv = window.visualViewport;
    if (vv) return Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    return 0;
  }

  reposition() {
    if (!this.bar) return;
    const lift = this.computeLift() + this.settings.bottomOffset;
    if (lift === this.lastLift) return;
    this.lastLift = lift;

    /* A transform, not `bottom`, so the per-frame tracking below stays on
     * the compositor and never triggers layout. */
    this.bar.style.transform = lift > 0 ? 'translateY(' + -lift + 'px)' : '';
    this.bar.toggleClass('is-lifted', lift > 0);
  }

  /* The anchor moves without firing any event we can listen for -- the
   * keyboard slides in over several frames and nothing reports it. So
   * while the bar is on screen we re-measure each frame; `reposition`
   * writes only when the number actually changes. The loop stops the
   * moment the bar hides. */
  startTracking() {
    if (this.raf != null) return;
    const tick = () => {
      this.raf = window.requestAnimationFrame(tick);
      this.reposition();
    };
    this.raf = window.requestAnimationFrame(tick);
  }

  stopTracking() {
    if (this.raf != null) window.cancelAnimationFrame(this.raf);
    this.raf = null;
  }
}

/* ------------------------------------------------------------------ */

class MobileKeyRowSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName('Keys').setHeading();

    const help = containerEl.createDiv({ cls: 'setting-item-description' });
    help.createEl('p', { text: 'One key per line, left to right. Put -- on its own line to start a second row.' });
    const list = help.createEl('ul');
    const item = (code, text) => {
      const li = list.createEl('li');
      li.createEl('code', { text: code });
      li.appendText(' — ' + text);
    };
    item('Esc  Tab  Left  Home  PgUp', 'named keys');
    item(':  /  -  #', 'literal characters');
    item('Ctrl  Shift  Alt  Meta', 'sticky modifier: tap = one-shot, tap again = locked, again = off');
    item('C-p  S-Tab  A-x', 'a key with modifiers already applied');
    item('cmd:editor:toggle-bold', 'run an Obsidian command');
    item('label=spec', 'override what the button says, e.g. ESC=Escape');

    new Setting(containerEl)
      .setClass('mkr-setting-keys')
      .addTextArea((text) => {
        text.setValue(this.plugin.settings.keys).onChange(async (value) => {
          this.plugin.settings.keys = value;
          await this.plugin.saveSettings();
        });
        text.inputEl.rows = 14;
        text.inputEl.style.width = '100%';
        text.inputEl.style.fontFamily = 'var(--font-monospace)';
      });

    new Setting(containerEl)
      .setName('Restore default keys')
      .addButton((btn) =>
        btn.setButtonText('Restore').onClick(async () => {
          this.plugin.settings.keys = DEFAULT_KEYS;
          await this.plugin.saveSettings();
          this.display();
        })
      );

    new Setting(containerEl).setName('Behaviour').setHeading();

    new Setting(containerEl)
      .setName('Apply modifiers to letters typed on Gboard')
      .setDesc(
        'Gboard does not send real key events for letters, so a sticky Ctrl can only reach them by ' +
          'cancelling the text insertion and re-sending it as a keypress. This makes Ctrl+letter work, ' +
          'but some IMEs get confused by a cancelled composition. Turn it off if typing starts ' +
          'dropping or duplicating characters; Esc, Tab and the arrows are unaffected either way.'
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.interceptTyping).onChange(async (v) => {
          this.plugin.settings.interceptTyping = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Keep the cursor’s column on Esc')
      .setDesc(
        'Vim moves the cursor one character left when you leave insert mode, so it lands on the last ' +
          'character you typed instead of past it. That is vim’s own behaviour — jj on the desktop does ' +
          'it too — but it costs a keypress to undo every time. This puts the cursor back. Only ever ' +
          'fires when Esc moved the cursor exactly one left on the same line.'
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.keepColumnOnEscape).onChange(async (v) => {
          this.plugin.settings.keepColumnOnEscape = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Always show')
      .setDesc('Keep the row on screen even when no editor or text field has focus.')
      .addToggle((t) =>
        t.setValue(this.plugin.settings.alwaysShow).onChange(async (v) => {
          this.plugin.settings.alwaysShow = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Show on desktop')
      .setDesc('For testing the row on the laptop. Off by default.')
      .addToggle((t) =>
        t.setValue(this.plugin.settings.showOnDesktop).onChange(async (v) => {
          this.plugin.settings.showOnDesktop = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Vibrate on tap')
      .addToggle((t) =>
        t.setValue(this.plugin.settings.haptics).onChange(async (v) => {
          this.plugin.settings.haptics = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl).setName('Layout').setHeading();

    new Setting(containerEl)
      .setName('Sit on top of Obsidian’s mobile toolbar')
      .setDesc(
        'The toolbar is measured every frame and the row is placed directly above it, which is what ' +
          'keeps the row above the keyboard. Turn this off only if you have the mobile toolbar ' +
          'disabled, or if the row ends up in the wrong place because of it.'
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.aboveMobileToolbar).onChange(async (v) => {
          this.plugin.settings.aboveMobileToolbar = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Pad the editor')
      .setDesc('Add scroll room at the bottom of the note so the row never covers the last line.')
      .addToggle((t) =>
        t.setValue(this.plugin.settings.padEditor).onChange(async (v) => {
          this.plugin.settings.padEditor = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Key height')
      .setDesc('Pixels.')
      .addSlider((s) =>
        s
          .setLimits(28, 64, 1)
          .setValue(this.plugin.settings.keyHeight)
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings.keyHeight = v;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('Label size')
      .setDesc('Pixels.')
      .addSlider((s) =>
        s
          .setLimits(10, 24, 1)
          .setValue(this.plugin.settings.fontSize)
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings.fontSize = v;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('Extra bottom gap')
      .setDesc('Pixels. Raise the row if it sits too low on your phone.')
      .addSlider((s) =>
        s
          .setLimits(0, 120, 2)
          .setValue(this.plugin.settings.bottomOffset)
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings.bottomOffset = v;
            await this.plugin.saveSettings();
          })
      );
  }
}

module.exports = MobileKeyRowPlugin;
