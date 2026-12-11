import { node } from "./dom.js";
import { dateTitle, localDayKey, pageCount, sortSavedCards, wordCount } from "../utils/savedWords.js";
import { pagesFromWords } from "../utils/stats.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The Calendar page (words added and pages newly read per day) and the page of one day. */
export function createCalendarController({ elements, state, createRow, study, navigate }) {
  let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let selectedDay = null;

  /** Words saved on a particular local day, newest first. */
  function wordsOnDay(key) {
    return sortSavedCards(state.flashcards.filter((card) => localDayKey(card.savedAt) === key), "newest");
  }

  /** Refreshes the selected day's words and study action. */
  function renderDay() {
    const cards = wordsOnDay(selectedDay);
    elements.dayWordsTitle.textContent = "Words added on " + dateTitle(selectedDay).replace(/, \d{4}$/, "");
    elements.dayToolbarDate.textContent = dateTitle(selectedDay);
    elements.dayWordsSubtitle.textContent = wordCount(cards.length) + " saved from your reading on " + dateTitle(selectedDay) + ".";
    elements.dayWordsList.replaceChildren();
    elements.studyDayButton.disabled = cards.length === 0;
    for (const card of cards) elements.dayWordsList.append(createRow(card));
    if (!cards.length) elements.dayWordsList.append(node("p", "vocab-empty", "No words were saved on this date."));
  }

  /** Navigates to a day chosen in the calendar. */
  function openDay(key) {
    selectedDay = key;
    renderDay();
    navigate("day");
  }

  /** One day of the month grid. */
  function dayCell(day, key, count, readWords, inMonth) {
    const button = node("button", "calendar-day");
    button.type = "button";
    if (!inMonth) button.classList.add("is-outside");
    if (key === localDayKey(new Date())) button.classList.add("is-today");
    if (count) button.classList.add("has-words");
    if (count >= 5) button.classList.add("is-busy");
    const pages = pagesFromWords(readWords);
    button.setAttribute(
      "aria-label",
      `${dateTitle(key)}: ${wordCount(count)} added${readWords ? `, ${pageCount(pages)} newly read` : ""}. Open day.`,
    );
    button.append(node("span", "calendar-day-number", String(day.getDate())), node("span", "calendar-day-count", wordCount(count)));
    if (readWords) {
      const read = node("span", "calendar-day-pages", pageCount(pages));
      read.title = `${pageCount(pages)} newly read`;
      button.append(read);
    }
    button.addEventListener("click", () => openDay(key));
    return button;
  }

  /** Builds a month planner from saved dates and the pages read for the first time. */
  function renderCalendar() {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    elements.calendarTitle.textContent = calendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    const counts = new Map();
    for (const card of state.flashcards) {
      const key = localDayKey(card.savedAt);
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
    }
    const offset = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cellCount = Math.ceil((offset + daysInMonth) / 7) * 7;
    let monthlyCount = 0;
    let monthlyReadWords = 0;
    let activeDays = 0;
    let peak = 0;

    elements.calendarGrid.replaceChildren(...WEEKDAYS.map((name) => node("div", "calendar-weekday", name)));
    for (let i = 0; i < cellCount; i += 1) {
      const day = new Date(year, month, 1 + i - offset);
      const key = localDayKey(day);
      const count = counts.get(key) || 0;
      const readWords = state.readWordsByDay[key] || 0;
      const inMonth = day.getMonth() === month;
      if (inMonth) {
        monthlyCount += count;
        monthlyReadWords += readWords;
        if (count) activeDays += 1;
        peak = Math.max(peak, count);
      }
      elements.calendarGrid.append(dayCell(day, key, count, readWords, inMonth));
    }
    elements.calendarMonthlyWords.textContent = String(monthlyCount);
    elements.calendarMonthlyPages.textContent = String(pagesFromWords(monthlyReadWords));
    elements.calendarActiveDays.textContent = String(activeDays);
    elements.calendarPeak.textContent = wordCount(peak);
  }

  /** Redraws the calendar and, when a day is open, that day. */
  function render() {
    renderCalendar();
    if (selectedDay) renderDay();
  }

  /** Moves the shown month by a number of months, or back to the current one (null). */
  function moveMonth(step) {
    const today = new Date();
    calendarMonth = step === null
      ? new Date(today.getFullYear(), today.getMonth(), 1)
      : new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + step, 1);
    renderCalendar();
  }

  elements.calendarPrevious.addEventListener("click", () => moveMonth(-1));
  elements.calendarNext.addEventListener("click", () => moveMonth(1));
  elements.calendarToday.addEventListener("click", () => moveMonth(null));
  elements.dayBack.addEventListener("click", () => navigate("calendar"));
  elements.studyDayButton.addEventListener("click", () => {
    study.start(wordsOnDay(selectedDay), dateTitle(selectedDay), "day");
  });

  return { render };
}
