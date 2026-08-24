"use strict";

/*
 * C++ Inline Auto-Highlight  +  Code-block Line Numbers
 * =========================================================================
 * Owns the things that need JavaScript; the bundled `styles.css` (auto-loaded
 * with this plugin) owns the palette, backgrounds and gutter look. Replaces
 * Codeblock Customizer.
 *
 *   FEATURE                         | Reading view        | Live Preview
 *   --------------------------------|---------------------|------------------
 *   Inline `code` C++ highlighting  | post-processor      | CM6 mark decos
 *     (folder-scoped)               | (Prism -> .token)   | (Prism -> .cppt-*)
 *   Per-block line numbers          | numbered grid rows  | CM6 line decoration
 *     (global, like CBC)            | (.cpp-cb-numbered)  | (.cpp-cb-codeline)
 *
 * No more `{cpp}` tag: CBC is gone, so untagged inline code just highlights.
 * A leading `{cpp}` (or any `{lang}`) prefix is stripped for backward compat.
 *
 * WHY CSS ALONE CAN'T DO IT: CSS only styles elements that already exist.
 * Inline code is one bare text node (nothing to colour) and code lines aren't
 * separate elements (nothing to number). Both need JS to inject markup first.
 *
 * Prism (with the `cpp` grammar) ships on window.Prism in Obsidian.
 * ========================================================================= */

const { Plugin, Notice, PluginSettingTab, Setting, loadPrism } = require("obsidian");

const DEFAULTS = {
  // Point these at your own vault in the plugin's settings tab. While
  // includeFolders is empty, nothing is highlighted.
  includeFolders: [],
  excludeFolders: [],
  readingInline: true,       // highlight inline code in Reading view (in-scope)
  lpInline: true,            // highlight inline code in Live Preview (in-scope)
  inlineLangDetect: true,    // auto-detect asm/shell (vs. cpp) in untagged inline code
  readingLineNumbers: true,  // number fenced blocks in Reading view (all notes)
  lpLineNumbers: true,       // number fenced blocks in Live Preview (all notes)
  readingBlockLangs: true,   // highlight asm/shell fenced blocks Prism/core misses (Reading view)
  lpBlockLangs: true,        // highlight asm/shell fenced blocks in Live Preview (net-new)

  // Appearance — drive the bundled styles.css via body classes / CSS vars.
  trueBlackStyling: true,    // apply the true-black palette + backgrounds + font
  activeLine: true,          // tint the active editor line
  ligatures: false,          // allow code-font ligatures (false = off)
  codeFont: "",              // override monospace stack ("" = bundled default)
  codeBackground: "#000000", // code surface colour ("" = bundled default)
};

// A doc line that opens/closes a fenced block: ``` or ~~~ (>=3), any indent.
const FENCE_RE = /^\s*(```|~~~)/;

// Same, but also captures the fence's language tag (only meaningful on the
// opening delimiter — the closing one has no info-string).
const FENCE_OPEN_RE = /^\s*(```|~~~)\s*([A-Za-z0-9_+-]*)/;

// Strip a leading {lang} tag (legacy {cpp} convention).
const TAG_RE = /^\s*\{[^}]*\}\s?/;

// Fence-tag families actually used across the vault (see plan notes): none of
// the "asm" spellings are real Prism language ids except nasm itself, and only
// sh/shell alias to Prism's real bash grammar -- console does not.
const ASM_LANGS = new Set(["asm", "x86asm", "assembly", "nasm"]);
const SHELL_LANGS = new Set(["bash", "shell", "sh", "console"]);

// Resolve a fence/tag language string to the Prism grammar that should render
// it, or null if it's not one we special-case (e.g. cpp, or unrecognized).
function grammarForLang(tag) {
  const t = (tag || "").toLowerCase();
  const Prism = window.Prism;
  if (!Prism || !Prism.languages) return null;
  if (ASM_LANGS.has(t)) return Prism.languages.nasm ? { id: "nasm", grammar: Prism.languages.nasm } : null;
  if (SHELL_LANGS.has(t)) return Prism.languages.bash ? { id: "bash", grammar: Prism.languages.bash } : null;
  return null;
}

// Heuristics for untagged inline `code` spans: does this look like x86 asm or
// a shell command rather than C++? Chosen to avoid tripping on ordinary C++
// (`push`/`int`/`test` alone aren't enough -- need a register/mnemonic pair,
// a directive, or a shell-specific marker).
const ASM_SIGNALS = [
  /\b(?:mov[lqbw]?|lea[qbwl]?|push|pop|call|ret|jmp|j[a-z]{1,3}|cmp[lqbw]?|test[lqbw]?|add[lqbw]?|sub[lqbw]?|imul|idiv|and|xor|not|shl|shr|sal|sar|nop|syscall|inc|dec)\b/i,
  /%?\b(?:e[abcd]x|r[abcd]x|[abcd][lh]|e?[sd]i|r[sd]i|e?[sb]p|r[sb]p|r(?:8|9|1[0-5])[dwb]?)\b/,
  /\$0x[0-9a-f]+|\$-?\d+\(%\w+\)/i,
  /\b(?:section|global|extern|\.text|\.data|\.bss)\b/i,
];
// A known command as the very FIRST word (optionally after "sudo ") is a
// strong standalone signal -- real C++ essentially never starts a line with
// a bare "grep"/"apt-get"/"ls" as an expression.
const SHELL_STRONG_RE = /^\s*(?:sudo\s+)?(?:cd|ls|grep|awk|sed|echo|export|cat|chmod|chown|mkdir|rm|cp|mv|curl|wget|ssh|git|make|gcc|g\+\+|apt|apt-get|pip|npm|tar|find|kill|ps|df|du|man)\b/;
const SHELL_SIGNALS = [
  /\b(?:cd|ls|grep|awk|sed|sudo|echo|export|cat|chmod|chown|mkdir|rm|cp|mv|curl|wget|ssh|git|make|gcc|g\+\+|apt|apt-get|pip|npm|tar|find|kill|ps|df|du|man)\b/,
  /\$\{?[A-Z_][A-Z0-9_]*\}?/,
  /(?:^|\s)--?[A-Za-z][\w-]*\b/,
  /&&|\|\||\|(?!\|)|>>|2>&1/,
];

function countMatches(text, patterns) {
  let n = 0;
  for (const re of patterns) if (re.test(text)) n++;
  return n;
}

// Pick a Prism grammar id for an untagged/tagged inline `code` span. explicitTag
// (from a legacy {lang} prefix) always wins when present -- it's the escape
// hatch for a heuristic false positive (e.g. `{cpp}mov(a, b)`).
function detectInlineLang(text, explicitTag) {
  const t = (explicitTag || "").trim().toLowerCase();
  if (t) {
    if (ASM_LANGS.has(t)) return "nasm";
    if (SHELL_LANGS.has(t)) return "bash";
    return "cpp";
  }
  if (/^#!/.test(text) || /^\s*[$#]\s/.test(text) || SHELL_STRONG_RE.test(text)) return "bash"; // strong signal alone
  const asmScore = countMatches(text, ASM_SIGNALS);
  const shellScore = countMatches(text, SHELL_SIGNALS);
  if (asmScore >= 2 && asmScore > shellScore) return "nasm";
  if (shellScore >= 2 && shellScore >= asmScore) return "bash";
  return "cpp";
}

// Prism token type -> CSS class used by the snippet for Live Preview inline.
// (Reading view uses Prism's own .token.* classes instead.)
const TOKEN_CLASS = {
  comment: "cppt-comment", prolog: "cppt-comment", cdata: "cppt-comment", doctype: "cppt-comment",
  keyword: "cppt-keyword", boolean: "cppt-keyword",
  string: "cppt-string", char: "cppt-string", "attr-value": "cppt-string",
  number: "cppt-number",
  function: "cppt-function", "function-definition": "cppt-function",
  "class-name": "cppt-type", builtin: "cppt-type",
  constant: "cppt-constant", symbol: "cppt-constant",
  variable: "cppt-variable", property: "cppt-variable", register: "cppt-variable",
  operator: "cppt-operator",
  punctuation: "cppt-punct",
  macro: "cppt-preproc", directive: "cppt-preproc", "directive-hash": "cppt-preproc",
  important: "cppt-preproc", parameter: "cppt-preproc",
};

module.exports = class CppInlineAuto extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.warnedNoPrism = false;

    // Load Obsidian's full Prism bundle (cpp/nasm/bash all included) up front
    // so nothing races Reading view's own lazy first-render trigger.
    try {
      await loadPrism();
    } catch (e) {
      console.warn("[cpp-inline-auto] loadPrism() unavailable, falling back to window.Prism:", e);
    }

    // Drive the bundled styles.css from settings (body classes + CSS vars).
    this.applyBodyStyling();

    // Reading view (runs late, after Obsidian's own Prism pass).
    this.registerMarkdownPostProcessor((el, ctx) => this.process(el, ctx), 1000);

    // Live Preview (CodeMirror 6). Wrapped so a missing CM module can't take
    // the reading-view side down with it.
    try {
      this.registerEditorExtension(this.buildEditorExtensions());
    } catch (e) {
      console.warn("[cpp-inline-auto] Live Preview features unavailable:", e);
    }

    this.addSettingTab(new CppSettingTab(this.app, this));

    this.addCommand({
      id: "add-current-folder-to-cpp-include",
      name: "Add current note’s folder to C++ auto-highlight list",
      callback: () => this.addCurrentFolder(),
    });
  }

  /* ===== bundled-CSS control (body classes + CSS variables) ============== */
  // styles.css gates its rules on these classes/vars, so the settings tab can
  // switch the look on/off live without touching Obsidian's snippet list.
  applyBodyStyling() {
    const b = document.body;
    b.classList.toggle("cpp-tb", !!this.settings.trueBlackStyling);
    b.classList.toggle("cpp-tb-active", !!this.settings.activeLine);
    b.classList.toggle("cpp-tb-liga", !!this.settings.ligatures);

    const font = (this.settings.codeFont || "").trim();
    if (font) b.style.setProperty("--cpp-user-font", font);
    else b.style.removeProperty("--cpp-user-font");

    const bg = (this.settings.codeBackground || "").trim();
    if (bg) b.style.setProperty("--cpp-bg", bg);
    else b.style.removeProperty("--cpp-bg");
  }

  onunload() {
    const b = document.body;
    b.classList.remove("cpp-tb", "cpp-tb-active", "cpp-tb-liga");
    b.style.removeProperty("--cpp-user-font");
    b.style.removeProperty("--cpp-bg");
  }

  /* ===== folder scoping (inline highlight only) ========================== */
  under(path, folder) {
    if (folder === "/" || folder === "") return true;
    const f = folder.replace(/\/+$/, "");
    return path === f || path.startsWith(f + "/");
  }

  inScope(path) {
    if (!path) return false;
    if ((this.settings.excludeFolders || []).some((f) => this.under(path, f))) return false;
    return (this.settings.includeFolders || []).some((f) => this.under(path, f));
  }

  /* ===== Reading-view post-processor ===================================== */
  process(el, ctx) {
    if (this.settings.readingBlockLangs) this.highlightUnmappedBlocks(el);
    if (this.settings.readingLineNumbers) this.addLineNumbers(el);

    if (this.settings.readingInline) {
      const path = ctx && ctx.sourcePath ? ctx.sourcePath : "";
      if (this.inScope(path)) this.highlightInline(el);
    }
  }

  // Catches fenced blocks whose language tag (asm/x86asm/assembly/console)
  // isn't a real Prism id, so Obsidian's own core Prism pass left them plain.
  // Must run BEFORE addLineNumbers, which shreds pre>code into a line grid.
  highlightUnmappedBlocks(el) {
    const Prism = window.Prism;
    if (!Prism || !Prism.languages) return;

    el.querySelectorAll('pre > code[class*="language-"]').forEach((code) => {
      if (code.querySelector(".token")) return; // core already handled it
      const langClass = [...code.classList].find((c) => c.startsWith("language-"));
      if (!langClass) return;
      const mapped = grammarForLang(langClass.slice("language-".length));
      if (!mapped) return;
      const text = code.textContent;
      if (!text) return;
      code.innerHTML = Prism.highlight(text, mapped.grammar, mapped.id);
    });
  }

  highlightInline(el) {
    const Prism = window.Prism;
    if (!Prism || !Prism.languages || !Prism.languages.cpp) {
      if (!this.warnedNoPrism) {
        console.warn("[cpp-inline-auto] window.Prism.languages.cpp unavailable; skipping.");
        this.warnedNoPrism = true;
      }
      return;
    }

    el.querySelectorAll("code").forEach((code) => {
      if (code.closest("pre")) return;                        // block code
      if (code.classList.contains("cpp-auto-inline")) return; // our prior pass
      if (code.querySelector(".token")) return;               // already tokenised
      let text = code.textContent;
      if (!text || !text.trim()) return;
      const tag = text.match(TAG_RE);
      if (tag) text = text.slice(tag[0].length);              // drop legacy {cpp}/{lang}
      if (!text.trim()) return;

      const lang = this.settings.inlineLangDetect
        ? detectInlineLang(text, tag ? tag[0].replace(/[{}\s]/g, "") : "")
        : "cpp";
      const grammar = Prism.languages[lang];
      if (!grammar) return;

      code.classList.add("cpp-auto-inline");
      code.innerHTML = Prism.highlight(text, grammar, lang);
    });
  }

  addLineNumbers(el) {
    el.querySelectorAll("pre > code").forEach((code) => {
      if (code.classList.contains("cpp-cb-numbered")) return;
      if (!code.textContent) return;

      const lines = splitIntoLines(code);
      if (lines.length > 1 && lines[lines.length - 1].textContent === "") lines.pop();

      // One CSS grid on <code> (number col + text col) so the gutter width is
      // shared across every row — uniform width, aligned divider, no wrapping.
      const frag = document.createDocumentFragment();
      for (const lineFrag of lines) {
        const num = document.createElement("span");
        num.className = "cpp-cb-lineno";
        num.setAttribute("aria-hidden", "true");
        const textSpan = document.createElement("span");
        textSpan.className = "cpp-cb-line-text";
        textSpan.appendChild(lineFrag);
        frag.appendChild(num);
        frag.appendChild(textSpan);
      }

      code.classList.add("cpp-cb-numbered");
      code.textContent = "";
      code.appendChild(frag);
    });
  }

  /* ===== Live Preview (CodeMirror 6) ===================================== */
  buildEditorExtensions() {
    const { Decoration, ViewPlugin, EditorView } = require("@codemirror/view");
    const { StateField, Compartment } = require("@codemirror/state");
    const plugin = this;

    /* --- line numbers: a line decoration carrying the number in data-ln.
     * The snippet turns this into a fixed-width padding gutter with the number
     * in an absolutely-positioned ::before. A real gutter (not inline content)
     * means soft-wrapped rows align under the code and the divider stays put
     * regardless of digit count. -------------------------------------------- */
    function buildLineNumbers(state) {
      const decos = [];
      const doc = state.doc;
      let inFence = false, n = 0;
      for (let i = 1; i <= doc.lines; i++) {
        const line = doc.line(i);
        if (FENCE_RE.test(line.text)) { inFence = !inFence; if (!inFence) n = 0; continue; }
        if (inFence) {
          n++;
          decos.push(
            Decoration.line({
              class: "cpp-cb-codeline",
              attributes: { "data-ln": String(n) },
            }).range(line.from)
          );
        }
      }
      return Decoration.set(decos, true);
    }

    const lineNumberField = StateField.define({
      create: (state) => buildLineNumbers(state),
      update: (value, tr) => (tr.docChanged ? buildLineNumbers(tr.state) : value),
      provide: (f) => EditorView.decorations.from(f),
    });

    /* --- inline highlight: mark decorations over inline-code token ranges - */
    const inlinePlugin = ViewPlugin.fromClass(
      class {
        constructor(view) { this.decorations = plugin.buildInline(view, Decoration); }
        update(u) {
          if (u.docChanged || u.viewportChanged) {
            this.decorations = plugin.buildInline(u.view, Decoration);
          }
        }
      },
      { decorations: (v) => v.decorations }
    );

    /* --- block language highlight: whole fenced asm/shell blocks, net-new
     * for Live Preview (Reading view already gets this from core + our own
     * highlightUnmappedBlocks). Not folder-scoped -- matches core's fenced
     * highlighting, which is global. -------------------------------------- */
    const blockLangPlugin = ViewPlugin.fromClass(
      class {
        constructor(view) { this.decorations = plugin.buildBlockLangs(view, Decoration); }
        update(u) {
          if (u.docChanged || u.viewportChanged) {
            this.decorations = plugin.buildBlockLangs(u.view, Decoration);
          }
        }
      },
      { decorations: (v) => v.decorations }
    );

    // Compartments let the settings toggles enable/disable each feature live.
    this.lnComp = new Compartment();
    this.ilComp = new Compartment();
    this.blComp = new Compartment();
    this.lineNumberField = lineNumberField;
    this.inlinePlugin = inlinePlugin;
    this.blockLangPlugin = blockLangPlugin;

    return [
      this.lnComp.of(this.settings.lpLineNumbers ? lineNumberField : []),
      this.ilComp.of(this.settings.lpInline ? inlinePlugin : []),
      this.blComp.of(this.settings.lpBlockLangs ? blockLangPlugin : []),
    ];
  }

  buildInline(view, Decoration) {
    const empty = Decoration.none;
    if (!this.inScope(this.pathForCM(view))) return empty;

    const Prism = window.Prism;
    if (!Prism || !Prism.languages || !Prism.languages.cpp) return empty;

    const doc = view.state.doc;
    const ranges = view.visibleRanges;
    if (!ranges.length) return empty;
    const vpFrom = ranges[0].from;
    const vpTo = ranges[ranges.length - 1].to;

    const detectLang = this.settings.inlineLangDetect;
    const decos = [];
    let inFence = false;
    for (let i = 1; i <= doc.lines; i++) {
      const line = doc.line(i);
      if (FENCE_RE.test(line.text)) { inFence = !inFence; continue; }
      if (inFence) continue;
      if (line.to < vpFrom || line.from > vpTo) continue;

      // Inline code: a run of N backticks ... matching N backticks (no line span).
      const re = /(`+)(.+?)\1/g;
      let m;
      while ((m = re.exec(line.text)) !== null) {
        const ticks = m[1].length;
        let inner = m[2];
        let innerStart = line.from + m.index + ticks;
        const tag = inner.match(TAG_RE);          // strip legacy {cpp}/{lang}
        if (tag) { innerStart += tag[0].length; inner = inner.slice(tag[0].length); }
        if (!inner.trim()) continue;

        const lang = detectLang
          ? detectInlineLang(inner, tag ? tag[0].replace(/[{}\s]/g, "") : "")
          : "cpp";
        const grammar = Prism.languages[lang];
        if (!grammar) continue;

        for (const t of tokenRanges(inner, Prism, grammar, lang)) {
          decos.push(
            Decoration.mark({ class: t.cls }).range(innerStart + t.from, innerStart + t.to)
          );
        }
      }
    }
    return Decoration.set(decos, true);
  }

  // Whole fenced asm/shell blocks: tokenize each block's full text at once
  // (so multi-line tokens like block comments stay intact), one Decoration
  // per matched token, offset back into absolute document positions.
  buildBlockLangs(view, Decoration) {
    const empty = Decoration.none;
    const Prism = window.Prism;
    if (!Prism || !Prism.languages) return empty;

    const doc = view.state.doc;
    const ranges = view.visibleRanges;
    if (!ranges.length) return empty;
    const vpFrom = ranges[0].from;
    const vpTo = ranges[ranges.length - 1].to;

    const decos = [];
    let inFence = false, fenceLang = "", blockFirstLine = null, blockLastLine = null;

    const flush = () => {
      if (!blockFirstLine) return;
      const mapped = grammarForLang(fenceLang);
      if (mapped && (blockLastLine.to >= vpFrom && blockFirstLine.from <= vpTo)) {
        const text = doc.sliceString(blockFirstLine.from, blockLastLine.to);
        for (const t of tokenRanges(text, Prism, mapped.grammar, mapped.id)) {
          decos.push(
            Decoration.mark({ class: t.cls }).range(blockFirstLine.from + t.from, blockFirstLine.from + t.to)
          );
        }
      }
      blockFirstLine = null; blockLastLine = null;
    };

    for (let i = 1; i <= doc.lines; i++) {
      const line = doc.line(i);
      const m = FENCE_OPEN_RE.exec(line.text);
      if (m) {
        if (!inFence) { inFence = true; fenceLang = (m[2] || "").toLowerCase(); }
        else { flush(); inFence = false; fenceLang = ""; }
        continue;
      }
      if (!inFence) continue;
      if (!blockFirstLine) blockFirstLine = line;
      blockLastLine = line;
    }
    flush(); // unterminated fence at EOF

    return Decoration.set(decos, true);
  }

  // Resolve the file path backing a CodeMirror EditorView (for folder scoping).
  pathForCM(cm) {
    let path = "";
    try {
      this.app.workspace.iterateAllLeaves((leaf) => {
        const v = leaf.view;
        if (v && v.editor && v.editor.cm === cm && v.file) path = v.file.path;
      });
    } catch (_) { /* internal shape changed; fall through to "" */ }
    return path;
  }

  /* ===== apply settings changes live ===================================== */
  async saveAndRefresh() {
    await this.saveData(this.settings);
    this.applyBodyStyling();   // reflect appearance toggles/vars immediately
    this.app.workspace.iterateAllLeaves((leaf) => {
      const v = leaf.view;
      if (!v) return;
      const cm = v.editor && v.editor.cm;
      if (cm && this.lnComp && this.ilComp && this.blComp) {
        cm.dispatch({
          effects: [
            this.lnComp.reconfigure(this.settings.lpLineNumbers ? this.lineNumberField : []),
            this.ilComp.reconfigure(this.settings.lpInline ? this.inlinePlugin : []),
            this.blComp.reconfigure(this.settings.lpBlockLangs ? this.blockLangPlugin : []),
          ],
        });
      }
      if (v.previewMode && typeof v.previewMode.rerender === "function") {
        v.previewMode.rerender(true);
      }
    });
  }

  /* ===== convenience command ============================================= */
  async addCurrentFolder() {
    const file = this.app.workspace.getActiveFile();
    if (!file) { new Notice("C++ auto-highlight: no active note."); return; }
    const folder = file.parent ? file.parent.path : "/";
    if (this.settings.includeFolders.includes(folder)) {
      new Notice("C++ auto-highlight: “" + folder + "” already included.");
      return;
    }
    this.settings.includeFolders.push(folder);
    await this.saveAndRefresh();
    new Notice("C++ auto-highlight: added “" + folder + "”.");
  }
};

/* =========================================================================
 * Settings tab
 * ========================================================================= */
class CppSettingTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings;

    containerEl.createEl("h3", { text: "Inline code highlighting (folder-scoped)" });

    new Setting(containerEl)
      .setName("Reading view")
      .setDesc("Auto-highlight untagged inline `code` as C++ in Reading view.")
      .addToggle((t) => t.setValue(s.readingInline).onChange(async (v) => {
        s.readingInline = v; await this.plugin.saveAndRefresh();
      }));

    new Setting(containerEl)
      .setName("Live Preview")
      .setDesc("Auto-highlight inline `code` as C++ while editing.")
      .addToggle((t) => t.setValue(s.lpInline).onChange(async (v) => {
        s.lpInline = v; await this.plugin.saveAndRefresh();
      }));

    new Setting(containerEl)
      .setName("Auto-detect asm/shell in inline code")
      .setDesc("If untagged inline `code` reads as x86 assembly or a shell command, "
             + "highlight it as that language instead of forcing C++. A leading "
             + "{cpp} tag always overrides the guess.")
      .addToggle((t) => t.setValue(s.inlineLangDetect).onChange(async (v) => {
        s.inlineLangDetect = v; await this.plugin.saveAndRefresh();
      }));

    containerEl.createEl("h3", { text: "Block language highlighting (asm / shell fences, all notes)" });

    new Setting(containerEl)
      .setName("Reading view")
      .setDesc("Highlight fenced blocks tagged asm/x86asm/assembly/console — tags "
             + "Prism doesn't recognize directly, so Obsidian's own pass leaves "
             + "them plain.")
      .addToggle((t) => t.setValue(s.readingBlockLangs).onChange(async (v) => {
        s.readingBlockLangs = v; await this.plugin.saveAndRefresh();
      }));

    new Setting(containerEl)
      .setName("Live Preview")
      .setDesc("Same, while editing — Live Preview has no fenced-block colour "
             + "for these languages otherwise.")
      .addToggle((t) => t.setValue(s.lpBlockLangs).onChange(async (v) => {
        s.lpBlockLangs = v; await this.plugin.saveAndRefresh();
      }));

    containerEl.createEl("h3", { text: "Code-block line numbers (all notes)" });

    new Setting(containerEl)
      .setName("Reading view")
      .addToggle((t) => t.setValue(s.readingLineNumbers).onChange(async (v) => {
        s.readingLineNumbers = v; await this.plugin.saveAndRefresh();
      }));

    new Setting(containerEl)
      .setName("Live Preview")
      .addToggle((t) => t.setValue(s.lpLineNumbers).onChange(async (v) => {
        s.lpLineNumbers = v; await this.plugin.saveAndRefresh();
      }));

    containerEl.createEl("h3", { text: "Appearance (bundled true-black styling)" });

    new Setting(containerEl)
      .setName("Apply true-black code styling")
      .setDesc("Master switch for the OLED palette, code backgrounds and font. "
             + "Off leaves code blocks with your theme's default look (line "
             + "numbers still work).")
      .addToggle((t) => t.setValue(s.trueBlackStyling).onChange(async (v) => {
        s.trueBlackStyling = v; await this.plugin.saveAndRefresh();
      }));

    new Setting(containerEl)
      .setName("Highlight active line")
      .setDesc("Faintly tint the code line the cursor is on (editor only).")
      .addToggle((t) => t.setValue(s.activeLine).onChange(async (v) => {
        s.activeLine = v; await this.plugin.saveAndRefresh();
      }));

    new Setting(containerEl)
      .setName("Code font ligatures")
      .setDesc("Off keeps == and -> as literal character pairs.")
      .addToggle((t) => t.setValue(s.ligatures).onChange(async (v) => {
        s.ligatures = v; await this.plugin.saveAndRefresh();
      }));

    new Setting(containerEl)
      .setName("Code font family")
      .setDesc("Overrides the monospace font for code. Comma-separated CSS "
             + "font stack. Leave empty for the bundled default "
             + "(JetBrains Mono → Cascadia Mono → Consolas → monospace).")
      .addText((t) => {
        t.setPlaceholder("e.g. Fira Code, Consolas, monospace");
        t.setValue(s.codeFont);
        t.onChange(async (val) => { s.codeFont = val; await this.plugin.saveAndRefresh(); });
      });

    new Setting(containerEl)
      .setName("Code background colour")
      .setDesc("The code surface colour in both views. Any CSS colour. Leave "
             + "empty for pure black (#000000).")
      .addText((t) => {
        t.setPlaceholder("#000000");
        t.setValue(s.codeBackground);
        t.onChange(async (val) => { s.codeBackground = val; await this.plugin.saveAndRefresh(); });
      });

    containerEl.createEl("h3", { text: "Folder scope (inline highlighting)" });

    new Setting(containerEl)
      .setName("Include folders")
      .setDesc("One path per line. Inline highlighting only runs in these folders.")
      .addTextArea((ta) => {
        ta.setValue((s.includeFolders || []).join("\n"));
        ta.inputEl.rows = 4;
        ta.inputEl.style.width = "100%";
        ta.onChange(async (val) => {
          s.includeFolders = val.split("\n").map((x) => x.trim()).filter(Boolean);
          await this.plugin.saveAndRefresh();
        });
      });

    new Setting(containerEl)
      .setName("Exclude folders")
      .setDesc("One path per line. These win over Include (kept neutral).")
      .addTextArea((ta) => {
        ta.setValue((s.excludeFolders || []).join("\n"));
        ta.inputEl.rows = 4;
        ta.inputEl.style.width = "100%";
        ta.onChange(async (val) => {
          s.excludeFolders = val.split("\n").map((x) => x.trim()).filter(Boolean);
          await this.plugin.saveAndRefresh();
        });
      });

    const note = containerEl.createEl("p", {
      text: "The full token palette lives in this plugin’s bundled styles.css; "
          + "the common knobs (on/off, font, background) are exposed above.",
    });
    note.style.color = "var(--text-muted)";
    note.style.fontSize = "0.85em";
  }
}

/* =========================================================================
 * Helpers
 * ========================================================================= */

// Flatten Prism.tokenize output into {from,to,cls} ranges (relative to text),
// for any grammar (cpp, nasm, bash, ...). Falls back to a token's Prism
// `.alias` when its own `.type` has no mapped class (e.g. nasm's `label` is
// aliased to `function`, bash's `shebang` to `important`).
function tokenRanges(text, Prism, grammar, langId) {
  const out = [];
  const tokens = Prism.tokenize(text, grammar || Prism.languages[langId]);
  (function walk(list, pos) {
    for (const t of list) {
      if (typeof t === "string") { pos += t.length; continue; }
      const len = tokenLength(t);
      const cls = TOKEN_CLASS[t.type] || (t.alias && TOKEN_CLASS[t.alias]);
      if (cls) out.push({ from: pos, to: pos + len, cls });
      if (Array.isArray(t.content)) walk(t.content, pos);
      pos += len;
    }
  })(tokens, 0);
  return out;
}

function tokenLength(t) {
  if (typeof t === "string") return t.length;
  if (Array.isArray(t.content)) return t.content.reduce((n, x) => n + tokenLength(x), 0);
  if (typeof t.content === "string") return t.content.length;
  return tokenLength(t.content);
}

/* splitIntoLines — break a rendered <code> into one DocumentFragment per line,
 * preserving Prism's nested .token spans even when a single token (block
 * comment, raw string) straddles newlines. openStack tracks which ancestor
 * clones are "open" on the current line, so it survives any nesting depth. */
function splitIntoLines(root) {
  const lines = [];
  let lineFrag = document.createDocumentFragment();
  let openStack = [];

  const cursor = () => (openStack.length ? openStack[openStack.length - 1].clone : lineFrag);

  function newLine() {
    lines.push(lineFrag);
    lineFrag = document.createDocumentFragment();
    openStack = openStack.map((a) => ({ orig: a.orig, clone: a.orig.cloneNode(false) }));
    let parent = lineFrag;
    for (const a of openStack) { parent.appendChild(a.clone); parent = a.clone; }
  }

  function recurse(node) {
    node.childNodes.forEach((child) => {
      if (child.nodeType === 3) {
        const parts = child.data.split("\n");
        for (let i = 0; i < parts.length; i++) {
          if (i > 0) newLine();
          if (parts[i]) cursor().appendChild(document.createTextNode(parts[i]));
        }
      } else if (child.nodeType === 1) {
        const clone = child.cloneNode(false);
        cursor().appendChild(clone);
        openStack.push({ orig: child, clone });
        recurse(child);
        openStack.pop();
      }
    });
  }

  recurse(root);
  lines.push(lineFrag);
  return lines;
}
