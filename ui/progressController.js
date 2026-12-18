import { button, node } from "./dom.js";
import { fetchStats } from "../services/activityService.js";
import { fetchPagesByDay, savePages } from "../services/pagesService.js";
import { localDayKey, pageCount } from "../utils/savedWords.js";
import { METRICS, dayParts, formatDuration, metricTotal } from "../utils/stats.js";

const number = (value) => value.toLocaleString("en-US");

const RANGES = [14, 30, 90];
const WARN_AT = 0.8; // share of the free monthly allowance at which a usage tile turns red
const USAGE_TITLES = { translate: "Translated", tts: "Voiced" };

/** Formats an ISO date as "Dec 3". */
function shortDate(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** The Progress page: headline figures, a form for the pages read, and a chart of time, reading, reviews and new words. */
export function createProgressController({ elements }) {
  let stats = null;
  let metric = "time";
  let range = 14;
  let loadId = 0;
  let pagesByDay = {};
  let typing = false; // the user is editing the page count: a late load must not overwrite it

  /** Builds the headline figures: today, streak, retention and this month's Google usage. */
  function renderTiles() {
    const today = stats.days.at(-1);
    const tiles = [
      [String(stats.due), "Due now", "words to review"],
      [
        formatDuration(today.read_seconds + today.study_seconds + today.trainer_seconds),
        "Today",
        `${pageCount(today.pages)} read · ${today.reviews} reviews`,
      ],
      [number(today.chars_read), "Characters today", `read · ${number(today.chars_scanned)} scanned`],
      [String(stats.streak), "Day streak", "days in a row with activity"],
      [stats.retention === null ? "–" : `${stats.retention}%`, "Retention", "Good or Easy answers, 30 days"],
    ];
    for (const [service, { used, limit }] of Object.entries(stats.usage)) {
      tiles.push([number(used), `${USAGE_TITLES[service]} this month`, `of ${number(limit)} free characters (Google)`, used >= WARN_AT * limit]);
    }
    elements.progressTiles.replaceChildren(...tiles.map(([value, title, note, warn]) => {
      const tile = node("div", "progress-tile");
      tile.classList.toggle("is-warning", Boolean(warn));
      tile.append(node("strong", "", value), node("span", "progress-tile-title", title), node("small", "", note));
      return tile;
    }));
  }

  /** Draws one stacked column per day for the chosen measure and period. */
  function renderChart() {
    const days = stats.days.slice(-range);
    const config = METRICS[metric];
    const totals = days.map((day) => dayParts(day, metric).reduce((sum, part) => sum + part.value, 0));
    const highest = Math.max(...totals);
    const total = metricTotal(days, metric);

    elements.progressTotal.textContent = total
      ? `Last ${range} days: ${config.format(total)} · best day ${config.format(Math.round(highest * 10) / 10)}`
      : `Nothing recorded in the last ${range} days. Read or study to fill the chart.`;
    elements.progressChart.setAttribute("aria-label", `${config.label}, last ${range} days. ${elements.progressTotal.textContent}`);
    elements.progressReadout.textContent = "Point at a day for details.";

    elements.progressChart.replaceChildren(...days.map((day, index) => {
      const column = node("div", "chart-column");
      const parts = dayParts(day, metric);
      const detail = parts.filter((part) => part.value).map((part) => `${part.label} ${config.format(part.value)}`);
      const summary = `${shortDate(day.date)}: ${detail.join(", ") || "no activity"}`;
      column.title = summary;
      column.addEventListener("pointerenter", () => { elements.progressReadout.textContent = summary; });
      for (const part of parts) {
        if (!part.value) continue;
        const segment = node("div", `chart-segment ${part.className}`);
        segment.style.height = `${(100 * part.value) / highest}%`;
        column.append(segment);
      }
      if (!totals[index]) column.classList.add("is-empty");
      return column;
    }));

    const middle = days[Math.floor(days.length / 2)];
    elements.progressAxis.replaceChildren(
      ...[days[0], middle, days.at(-1)].map((day) => node("span", "", shortDate(day.date))),
    );
    elements.progressLegend.replaceChildren(...config.parts.map((part) => {
      const item = node("li", "", part.label);
      item.prepend(node("i", `chart-swatch ${part.className}`));
      return item;
    }));
    elements.progressLegend.classList.toggle("hidden", config.parts.length < 2);
  }

  /** Marks the selected option of a button group. */
  function markSelected(group, value) {
    for (const item of group.children) item.setAttribute("aria-pressed", String(item.dataset.value === value));
  }

  /** Builds a group of toggle buttons that report the chosen value. */
  function fillOptions(group, options, selected, onChoose) {
    group.replaceChildren(...options.map(([value, label]) => {
      const option = button("segment", label, () => {
        markSelected(group, value);
        onChoose(value);
      });
      option.dataset.value = value;
      return option;
    }));
    markSelected(group, selected);
  }

  /** Shows the pages already entered for the chosen day. */
  function showEnteredPages() {
    const pages = pagesByDay[elements.pagesDay.value];
    elements.pagesCount.value = pages ? String(pages) : "";
    typing = false;
  }

  /** Stores the typed page count for the chosen day, then refreshes the figures. */
  async function submitPages(event) {
    event.preventDefault();
    const day = elements.pagesDay.value;
    const pages = Number(elements.pagesCount.value || 0);
    if (!day || !Number.isInteger(pages) || pages < 0) {
      elements.pagesStatus.textContent = "Enter a whole number of pages.";
      return;
    }
    elements.savePagesButton.disabled = true;
    try {
      await savePages(day, pages);
      elements.pagesStatus.textContent = pages ? `Saved: ${pageCount(pages)} on this day.` : "Cleared.";
      typing = false; // show what is stored once the figures reload
      await load();
    } catch (error) {
      console.error("Could not save pages:", error);
      elements.pagesStatus.textContent = "Could not save. Check the database and try again.";
    } finally {
      elements.savePagesButton.disabled = false;
    }
  }

  /** Fetches fresh figures and draws the page. Called each time the page is opened. */
  async function load() {
    const id = ++loadId;
    elements.progressStatus.textContent = stats ? "" : "Loading…";
    try {
      const [loaded, entered] = await Promise.all([fetchStats(Math.max(...RANGES)), fetchPagesByDay()]);
      if (id !== loadId) return;
      stats = loaded;
      pagesByDay = entered;
      if (!typing) showEnteredPages();
      elements.progressStatus.textContent = "";
      renderTiles();
      renderChart();
    } catch (error) {
      if (id !== loadId) return;
      console.error("Could not load progress:", error);
      elements.progressStatus.textContent = "Progress is unavailable. Start PostgreSQL and reload.";
    }
  }

  elements.pagesDay.max = localDayKey(new Date());
  elements.pagesDay.value = elements.pagesDay.max;
  elements.pagesCount.addEventListener("input", () => { typing = true; });
  elements.pagesDay.addEventListener("change", showEnteredPages);
  elements.pagesForm.addEventListener("submit", submitPages);
  fillOptions(
    elements.progressMetrics,
    Object.entries(METRICS).map(([key, config]) => [key, config.label]),
    metric,
    (value) => { metric = value; if (stats) renderChart(); },
  );
  fillOptions(
    elements.progressRanges,
    RANGES.map((days) => [String(days), `${days} days`]),
    String(range),
    (value) => { range = Number(value); if (stats) renderChart(); },
  );

  return { load };
}
