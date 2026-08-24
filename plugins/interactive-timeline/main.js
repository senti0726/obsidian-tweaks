"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => InteractiveTimelinePlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian4 = require("obsidian");

// src/parser/parse.ts
var DATE_RE = /^#{0,6}\s*(\d{4}-\d{2}-\d{2})\b\s*(.*)$/;
var LIST_ITEM_RE = /^([-*+])\s+(.+)$/;
var NESTED_RE = /^(\s+)([-*+])\s+(.+)$|^(\s+)(\S.*)$/;
var TAG_RE = /#([a-zA-Z]\w*)/g;
var CONFIG_RE = /^([a-z_]+)\s*:\s*(.+)$/;
function parse(source, defaultSort = "asc") {
  var _a, _b;
  const lines = source.split(/\r?\n/);
  const warnings = [];
  const config = {};
  const days = [];
  let i = 0;
  const sepIdx = lines.findIndex((l) => l.trim() === "---");
  if (sepIdx !== -1) {
    for (let j = 0; j < sepIdx; j++) {
      const m = lines[j].match(CONFIG_RE);
      if (m) {
        const key = m[1].trim();
        const val = m[2].trim();
        if (key === "title" || key === "sort") {
          config[key] = val;
        } else {
          warnings.push(`Unknown config key: "${key}"`);
        }
      }
    }
    i = sepIdx + 1;
  }
  let currentDay = null;
  let currentAchievement = null;
  for (; i < lines.length; i++) {
    const line = lines[i];
    const dayMatch = line.match(DATE_RE);
    if (dayMatch) {
      currentAchievement = null;
      currentDay = {
        date: dayMatch[1],
        label: dayMatch[2].trim() || void 0,
        achievements: []
      };
      days.push(currentDay);
      continue;
    }
    if (!currentDay) continue;
    const listMatch = line.match(LIST_ITEM_RE);
    if (listMatch) {
      const raw = listMatch[2];
      const tags = extractTags(raw);
      currentAchievement = {
        id: `${currentDay.date}-${currentDay.achievements.length}`,
        // Tags are surfaced as chips, so strip the inline #tokens from the
        // displayed text to avoid showing each tag twice.
        text: stripTags(raw),
        tags
      };
      currentDay.achievements.push(currentAchievement);
      continue;
    }
    const nestedMatch = line.match(NESTED_RE);
    if (nestedMatch && currentAchievement) {
      const detail = (_b = (_a = nestedMatch[3]) != null ? _a : nestedMatch[5]) != null ? _b : "";
      currentAchievement.detail = currentAchievement.detail ? currentAchievement.detail + "\n" + detail : detail;
      continue;
    }
    if (line.trim() !== "") {
      warnings.push(`Ignored line ${i + 1}: "${line.trim()}"`);
    }
  }
  let sort = defaultSort;
  if (config.sort === "asc" || config.sort === "desc") {
    sort = config.sort;
  } else if (config.sort) {
    warnings.push(`Unknown sort value "${config.sort}", using "${defaultSort}"`);
  }
  days.sort(
    (a, b) => sort === "asc" ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)
  );
  if (days.length === 0) {
    warnings.push('No day sections found. Add a line like "## 2026-06-18" to start a day.');
  }
  return { title: config.title, sort, days, warnings };
}
function extractTags(text) {
  const tags = [];
  let m;
  TAG_RE.lastIndex = 0;
  while ((m = TAG_RE.exec(text)) !== null) {
    tags.push(m[1]);
  }
  return tags;
}
function stripTags(text) {
  return text.replace(/#[a-zA-Z]\w*/g, "").replace(/\s{2,}/g, " ").replace(/\s+([.,;:!?])/g, "$1").trim();
}

// src/render/renderTimeline.ts
var import_obsidian2 = require("obsidian");

// src/render/colors.ts
var PALETTE = [
  "#e06c75",
  // red
  "#d19a66",
  // orange
  "#e5c07b",
  // yellow
  "#98c379",
  // green
  "#56b6c2",
  // teal
  "#61afef",
  // blue
  "#c678dd",
  // purple
  "#e84393"
  // pink
];
function accentForTag(tag, overrides = {}) {
  if (overrides[tag]) return overrides[tag];
  let h = 0;
  for (let i = 0; i < tag.length; i++) {
    h = h * 31 + tag.charCodeAt(i) >>> 0;
  }
  return PALETTE[h % PALETTE.length];
}
function accentForTags(tags, overrides = {}) {
  if (tags.length === 0) return void 0;
  return accentForTag(tags[0], overrides);
}

// src/render/interaction.ts
var import_obsidian = require("obsidian");

// src/render/paths.ts
function joinPath(folder, name) {
  const f = folder.trim().replace(/^\/+|\/+$/g, "");
  return f ? `${f}/${name}` : name;
}
function noteBasename(path) {
  var _a;
  const file = (_a = path.split("/").pop()) != null ? _a : path;
  return file.replace(/\.md$/i, "");
}

// src/render/interaction.ts
var DRAG_THRESHOLD = 6;
function enableHorizontalScroll(scrollEl) {
  scrollEl.addEventListener(
    "wheel",
    (e) => {
      if (e.shiftKey) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (e.deltaY === 0) return;
      const max = scrollEl.scrollWidth - scrollEl.clientWidth;
      if (max <= 0) return;
      const atStart = scrollEl.scrollLeft <= 0 && e.deltaY < 0;
      const atEnd = scrollEl.scrollLeft >= max && e.deltaY > 0;
      if (atStart || atEnd) return;
      e.preventDefault();
      scrollEl.scrollLeft += e.deltaY;
    },
    { passive: false }
  );
  let down = false;
  let dragging = false;
  let startX = 0;
  let startLeft = 0;
  scrollEl.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const target = e.target;
    if (target.closest("a, .itl-card-body, .itl-card-detail")) return;
    down = true;
    dragging = false;
    startX = e.clientX;
    startLeft = scrollEl.scrollLeft;
  });
  scrollEl.addEventListener("pointermove", (e) => {
    if (!down) return;
    const dx = e.clientX - startX;
    if (!dragging && Math.abs(dx) > DRAG_THRESHOLD) {
      dragging = true;
      scrollEl.addClass("itl-dragging");
      scrollEl.setPointerCapture(e.pointerId);
    }
    if (dragging) {
      scrollEl.scrollLeft = startLeft - dx;
      e.preventDefault();
    }
  });
  const endDrag = (e) => {
    if (dragging) {
      if (scrollEl.hasPointerCapture(e.pointerId)) {
        scrollEl.releasePointerCapture(e.pointerId);
      }
      const swallow = (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
      };
      scrollEl.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => scrollEl.removeEventListener("click", swallow, true), 0);
    }
    down = false;
    dragging = false;
    scrollEl.removeClass("itl-dragging");
  };
  scrollEl.addEventListener("pointerup", endDrag);
  scrollEl.addEventListener("pointercancel", endDrag);
}
async function openDailyNote(app, dateISO, settings, sourcePath) {
  const name = (0, import_obsidian.moment)(dateISO, "YYYY-MM-DD").format(settings.dailyNoteFormat);
  const linktext = joinPath(settings.dailyNoteFolder, name);
  const exists = app.metadataCache.getFirstLinkpathDest(linktext, sourcePath) !== null;
  if (!exists) {
    if (!settings.createDailyNoteIfMissing) {
      new import_obsidian.Notice(`Daily note not found: ${linktext}`);
      return;
    }
    const created = await createDailyNote(app, linktext, dateISO, settings);
    if (!created) return;
  }
  void app.workspace.openLinkText(linktext, sourcePath, settings.openDailyNoteInNewPane);
}
async function createDailyNote(app, linktext, dateISO, settings) {
  const filePath = linktext.endsWith(".md") ? linktext : `${linktext}.md`;
  const folder = filePath.split("/").slice(0, -1).join("/");
  if (folder && !app.vault.getAbstractFileByPath(folder)) {
    try {
      await app.vault.createFolder(folder);
    } catch (e) {
    }
  }
  const content = await templateContent(app, dateISO, filePath, settings);
  try {
    const file = await app.vault.create(filePath, content);
    new import_obsidian.Notice(`Created daily note: ${filePath}`);
    return file;
  } catch (e) {
    new import_obsidian.Notice(`Couldn't create daily note: ${e.message}`);
    return null;
  }
}
async function templateContent(app, dateISO, filePath, settings) {
  const raw = settings.dailyNoteTemplate.trim();
  if (!raw) return "";
  const tplPath = raw.endsWith(".md") ? raw : `${raw}.md`;
  const tpl = app.vault.getAbstractFileByPath(tplPath);
  if (!(tpl instanceof import_obsidian.TFile)) {
    new import_obsidian.Notice(`Daily note template not found: ${tplPath}`);
    return "";
  }
  const body = await app.vault.read(tpl);
  const date = (0, import_obsidian.moment)(dateISO, "YYYY-MM-DD");
  const now = (0, import_obsidian.moment)();
  const title = noteBasename(filePath);
  return body.replace(/{{\s*title\s*}}/gi, title).replace(/{{\s*date(?::([^}]+))?\s*}}/gi, (_m, f) => date.format((f != null ? f : "YYYY-MM-DD").trim())).replace(/{{\s*time(?::([^}]+))?\s*}}/gi, (_m, f) => now.format((f != null ? f : "HH:mm").trim()));
}
function navigateMonth(app, delta, model, sourcePath, settings) {
  const fmt = settings.monthNoteFormat;
  let m = (0, import_obsidian.moment)(noteBasename(sourcePath), fmt, true);
  if (!m.isValid() && model.title) m = (0, import_obsidian.moment)(model.title, fmt, true);
  if (!m.isValid()) {
    new import_obsidian.Notice("Can't determine the current month for navigation.");
    return;
  }
  const name = m.add(delta, "month").format(fmt);
  const linktext = joinPath(settings.achievementTimelineFolder, name);
  const dest = app.metadataCache.getFirstLinkpathDest(linktext, sourcePath);
  if (!dest) {
    new import_obsidian.Notice(`No timeline note for ${name}.`);
    return;
  }
  void app.workspace.openLinkText(linktext, sourcePath, false);
}

// src/render/layout.ts
var MS_PER_DAY = 864e5;
function pad(n) {
  return String(n).padStart(2, "0");
}
function toISO(d) {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
function parseISO(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function localISO(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function buildCells(days, todayISO) {
  if (days.length === 0) return [];
  const byDate = /* @__PURE__ */ new Map();
  for (const d of days) byDate.set(d.date, d);
  const sorted = days.map((d) => d.date).sort();
  const first = parseISO(sorted[0]);
  const last = parseISO(sorted[sorted.length - 1]);
  let start = first;
  let end = last;
  if (first.getUTCFullYear() === last.getUTCFullYear() && first.getUTCMonth() === last.getUTCMonth()) {
    start = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1));
    end = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  }
  const cells = [];
  for (let t = start.getTime(); t <= end.getTime(); t += MS_PER_DAY) {
    const d = new Date(t);
    const iso = toISO(d);
    cells.push({
      date: iso,
      dayOfMonth: d.getUTCDate(),
      weekday: d.getUTCDay(),
      day: byDate.get(iso),
      isFuture: iso > todayISO,
      isToday: iso === todayISO
    });
  }
  return cells;
}
var MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];
function monthTitle(days) {
  if (days.length === 0) return "";
  const dates = days.map((d) => d.date).sort();
  const fmt = (iso) => {
    const [y, m] = iso.split("-");
    return `${MONTH_NAMES[Number(m) - 1]} ${y}`;
  };
  const first = fmt(dates[0]);
  const last = fmt(dates[dates.length - 1]);
  return first === last ? first : `${first} \u2013 ${last}`;
}
function placeAchievements(achievements, mode) {
  if (mode === "below") return { above: [], below: achievements.slice() };
  const above = [];
  const below = [];
  achievements.forEach((a, i) => (i % 2 === 0 ? above : below).push(a));
  return { above, below };
}

// src/render/renderTimeline.ts
function renderTimeline(model, el, ctx, app, settings) {
  var _a, _b;
  const child = new import_obsidian2.MarkdownRenderChild(el);
  ctx.addChild(child);
  const root = el.createDiv({ cls: "itl-root" });
  const header = root.createDiv({ cls: "itl-header" });
  const prev = header.createSpan({ cls: "itl-nav itl-nav-prev", text: "\u2039", attr: { "aria-label": "Previous month" } });
  header.createDiv({ cls: "itl-title", text: (_a = model.title) != null ? _a : monthTitle(model.days) });
  const next = header.createSpan({ cls: "itl-nav itl-nav-next", text: "\u203A", attr: { "aria-label": "Next month" } });
  prev.addEventListener("click", () => navigateMonth(app, -1, model, ctx.sourcePath, settings));
  next.addEventListener("click", () => navigateMonth(app, 1, model, ctx.sourcePath, settings));
  if (model.days.length === 0) {
    const err = root.createDiv({ cls: "itl-error" });
    err.createDiv({ cls: "itl-error-title", text: "No day sections found" });
    err.createDiv({
      cls: "itl-error-hint",
      text: 'Start a day with a line like "## 2026-06-18", then list achievements as "- ...".'
    });
    renderWarnings(root, model.warnings);
    return;
  }
  const cells = buildCells(model.days, localISO(/* @__PURE__ */ new Date()));
  if (cells.length > settings.warnOnLargeTimeline) {
    root.createDiv({
      cls: "itl-hint",
      text: `This timeline spans ${cells.length} days. Consider splitting it across monthly notes for readability.`
    });
  }
  const scroll = root.createDiv({ cls: "itl-scroll" });
  enableHorizontalScroll(scroll);
  const track = scroll.createDiv({ cls: "itl-track" });
  for (const cell of cells) {
    const dayEl = track.createDiv({ cls: "itl-day" });
    if (cell.isFuture) dayEl.addClass("itl-day--future");
    if (cell.isToday) dayEl.addClass("itl-day--today");
    const aboveEl = dayEl.createDiv({ cls: "itl-cards itl-cards-above" });
    const cellEl = dayEl.createDiv({ cls: "itl-cell" });
    const belowEl = dayEl.createDiv({ cls: "itl-cards itl-cards-below" });
    cellEl.createSpan({ cls: "itl-cell-dom", text: String(cell.dayOfMonth) });
    if ((_b = cell.day) == null ? void 0 : _b.label) {
      cellEl.createSpan({ cls: "itl-cell-label", text: cell.day.label });
    }
    if (!cell.isFuture) {
      cellEl.addClass("itl-cell--link");
      cellEl.setAttribute("role", "link");
      cellEl.setAttribute("aria-label", `Open daily note for ${cell.date}`);
      cellEl.addEventListener("click", () => {
        void openDailyNote(app, cell.date, settings, ctx.sourcePath);
      });
    }
    if (cell.isFuture || !cell.day) continue;
    const { above, below } = placeAchievements(cell.day.achievements, settings.cardPlacement);
    renderSide(aboveEl, above, app, ctx, child, settings);
    renderSide(belowEl, below, app, ctx, child, settings);
  }
  renderWarnings(root, model.warnings);
}
function renderSide(container, achievements, app, ctx, child, settings) {
  achievements.forEach((a) => {
    const card = container.createDiv({ cls: "itl-card" });
    const accent = accentForTags(a.tags, settings.tagColors);
    if (accent) card.style.setProperty("--itl-card-accent", accent);
    card.createDiv({ cls: "itl-connector" });
    const body = card.createDiv({ cls: "itl-card-body" });
    void import_obsidian2.MarkdownRenderer.render(app, a.text, body, ctx.sourcePath, child);
    if (a.detail) {
      const detail = card.createDiv({ cls: "itl-card-detail" });
      void import_obsidian2.MarkdownRenderer.render(app, a.detail, detail, ctx.sourcePath, child);
    }
    if (settings.showTags && a.tags.length) {
      const chips = card.createDiv({ cls: "itl-tags" });
      a.tags.forEach((t) => {
        const chip = chips.createSpan({ cls: "itl-tag", text: `#${t}` });
        const c = accentForTags([t], settings.tagColors);
        if (c) chip.style.setProperty("--itl-card-accent", c);
      });
    }
  });
}
function renderWarnings(root, warnings) {
  if (!warnings.length) return;
  const det = root.createEl("details", { cls: "itl-warnings" });
  det.createEl("summary", {
    text: `${warnings.length} parse warning${warnings.length > 1 ? "s" : ""}`
  });
  const ul = det.createEl("ul");
  warnings.forEach((w) => ul.createEl("li", { text: w }));
}

// src/settings.ts
var import_obsidian3 = require("obsidian");
var DEFAULT_TAG_COLORS = {
  learning: "#c678dd",
  health: "#56b6c2",
  dev: "#61afef"
};
var DEFAULT_SETTINGS = {
  sortDefault: "asc",
  cardPlacement: "alternate",
  showTags: true,
  dailyNoteFolder: "",
  dailyNoteFormat: "YYYY-MM-DD",
  openDailyNoteInNewPane: false,
  createDailyNoteIfMissing: true,
  dailyNoteTemplate: "",
  achievementTimelineFolder: "Achievement Timeline",
  monthNoteFormat: "MMMM YYYY",
  tagColors: { ...DEFAULT_TAG_COLORS },
  warnOnLargeTimeline: 60
};
var InteractiveTimelineSettingTab = class extends import_obsidian3.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Interactive Timeline" });
    new import_obsidian3.Setting(containerEl).setName("Default sort order").setDesc("Order days are displayed. asc = oldest left, desc = newest left.").addDropdown(
      (d) => d.addOption("asc", "Ascending (oldest first)").addOption("desc", "Descending (newest first)").setValue(this.plugin.settings.sortDefault).onChange(async (v) => {
        this.plugin.settings.sortDefault = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Card placement").setDesc("Where achievement cards branch relative to the day cell.").addDropdown(
      (d) => d.addOption("alternate", "Alternate above / below").addOption("below", "All below").setValue(this.plugin.settings.cardPlacement).onChange(async (v) => {
        this.plugin.settings.cardPlacement = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Display tags").setDesc("Show #tag chips on the achievement cards. Tag colors still apply when off.").addToggle(
      (t) => t.setValue(this.plugin.settings.showTags).onChange(async (v) => {
        this.plugin.settings.showTags = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Daily note folder").setDesc("Folder for daily notes (leave blank for vault root).").addText(
      (t) => t.setValue(this.plugin.settings.dailyNoteFolder).onChange(async (v) => {
        this.plugin.settings.dailyNoteFolder = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Daily note format").setDesc("Moment.js format for daily note filenames. Default: YYYY-MM-DD.").addText(
      (t) => t.setValue(this.plugin.settings.dailyNoteFormat).onChange(async (v) => {
        this.plugin.settings.dailyNoteFormat = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Open daily note in new pane").addToggle(
      (t) => t.setValue(this.plugin.settings.openDailyNoteInNewPane).onChange(async (v) => {
        this.plugin.settings.openDailyNoteInNewPane = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Create daily note if missing").setDesc("Clicking a day with no daily note creates one (instead of just a notice).").addToggle(
      (t) => t.setValue(this.plugin.settings.createDailyNoteIfMissing).onChange(async (v) => {
        this.plugin.settings.createDailyNoteIfMissing = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Daily note template").setDesc(
      "Optional template note for created daily notes (e.g. Templates/Daily). Supports {{title}}, {{date}}, {{date:FORMAT}}, {{time}}, {{time:FORMAT}}."
    ).addText(
      (t) => t.setPlaceholder("Templates/Daily").setValue(this.plugin.settings.dailyNoteTemplate).onChange(async (v) => {
        this.plugin.settings.dailyNoteTemplate = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Achievement Timeline folder").setDesc('Folder containing monthly timeline notes. Default: "Achievement Timeline".').addText(
      (t) => t.setValue(this.plugin.settings.achievementTimelineFolder).onChange(async (v) => {
        this.plugin.settings.achievementTimelineFolder = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Month note format").setDesc('Moment.js format for monthly note names. Default: "MMMM YYYY" \u2192 "June 2026".').addText(
      (t) => t.setValue(this.plugin.settings.monthNoteFormat).onChange(async (v) => {
        this.plugin.settings.monthNoteFormat = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian3.Setting(containerEl).setName("Warn on large timeline").setDesc("Show a hint when a block exceeds this many days.").addText(
      (t) => t.setValue(String(this.plugin.settings.warnOnLargeTimeline)).onChange(async (v) => {
        const n = parseInt(v);
        if (!isNaN(n) && n > 0) {
          this.plugin.settings.warnOnLargeTimeline = n;
          await this.plugin.saveSettings();
        }
      })
    );
    this.renderTagColors(containerEl);
  }
  // A small editor for tag → accent color overrides. Each configured tag is a
  // row with a color picker and a remove button; an "add" row appends new tags
  // (seeded with their automatic palette color). Tags not listed here still get
  // a stable hash color, so this only overrides what you choose to.
  renderTagColors(containerEl) {
    new import_obsidian3.Setting(containerEl).setName("Tag colors").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Accent color per #tag. Unlisted tags fall back to an automatic color."
    });
    const tags = Object.keys(this.plugin.settings.tagColors).sort();
    for (const tag of tags) {
      new import_obsidian3.Setting(containerEl).setName(`#${tag}`).addColorPicker(
        (cp) => cp.setValue(this.plugin.settings.tagColors[tag]).onChange(async (v) => {
          this.plugin.settings.tagColors[tag] = v;
          await this.plugin.saveSettings();
        })
      ).addExtraButton(
        (b) => b.setIcon("trash").setTooltip("Remove").onClick(async () => {
          delete this.plugin.settings.tagColors[tag];
          await this.plugin.saveSettings();
          this.display();
        })
      );
    }
    let pending = "";
    new import_obsidian3.Setting(containerEl).setName("Add tag color").addText(
      (t) => t.setPlaceholder("tag (no #)").onChange((v) => {
        pending = v;
      })
    ).addButton(
      (b) => b.setButtonText("Add").setCta().onClick(async () => {
        const tag = pending.trim().replace(/^#/, "");
        if (!tag) return;
        if (this.plugin.settings.tagColors[tag] === void 0) {
          this.plugin.settings.tagColors[tag] = accentForTag(tag);
          await this.plugin.saveSettings();
        }
        this.display();
      })
    );
  }
};

// src/main.ts
var InteractiveTimelinePlugin = class extends import_obsidian4.Plugin {
  constructor() {
    super(...arguments);
    this.settings = DEFAULT_SETTINGS;
  }
  async onload() {
    await this.loadSettings();
    this.addSettingTab(new InteractiveTimelineSettingTab(this.app, this));
    this.registerMarkdownCodeBlockProcessor("timeline", (source, el, ctx) => {
      const model = parse(source, this.settings.sortDefault);
      renderTimeline(model, el, ctx, this.app, this.settings);
    });
  }
  async loadSettings() {
    const data = await this.loadData();
    this.settings = Object.assign({}, DEFAULT_SETTINGS, data);
    if (!this.settings.tagColors || Object.keys(this.settings.tagColors).length === 0) {
      this.settings.tagColors = { ...DEFAULT_TAG_COLORS };
    }
  }
  async saveSettings() {
    await this.saveData(this.settings);
  }
};
