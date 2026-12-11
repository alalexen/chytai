import { node } from "./dom.js";
import { removeFlashcards } from "../services/flashcardsService.js";
import { displayDay, filterSavedCards, groupBySavedDay, wordCount } from "../utils/savedWords.js";

/** The Vocabulary page: search, sort, filter, words grouped by day, and starting Study. */
export function createSavedWordsController({ elements, state, selectedIds, createTile, study, onCardsChanged }) {
  let search = "";
  let sort = "newest";
  let filter = "all";
  const collapsedDays = new Set(); // days the user folded in the list
  let daysInitialized = false;
  let lastSelectedId = null; // anchor for Shift-click range selection

  const visibleCards = () => filterSavedCards(state.flashcards, { search, filter, sort });

  /** Reflects the current selection in the study, select-all and delete actions. */
  function updateSelectionActions() {
    const count = selectedIds.size;
    const visible = visibleCards();
    elements.studySavedButton.textContent = count ? `Study selected (${count})` : "Study saved words";
    elements.studySavedButton.disabled = state.flashcards.length === 0;
    elements.savedDeleteSelectedButton.classList.toggle("hidden", count === 0);
    elements.savedDeleteSelectedButton.textContent = `Delete selected (${count})`;
    elements.savedSelectAllButton.classList.toggle("hidden", visible.length === 0);
    elements.savedSelectAllButton.textContent = visible.every((card) => selectedIds.has(card.id)) ? "Clear selection" : "Select all";
  }

  /** Checkboxes of the words currently on screen, in display order (folded days are skipped). */
  const visibleChecks = () => [...elements.savedWordsGroups.querySelectorAll(".vocab-check")].filter((check) => check.offsetParent);

  /** Card ids by their text form: a checkbox's data attribute is always a string. */
  const idsByText = () => new Map(state.flashcards.map((card) => [String(card.id), card.id]));

  /** Makes the checkboxes match the selection. */
  function syncChecks() {
    const ids = idsByText();
    for (const check of elements.savedWordsGroups.querySelectorAll(".vocab-check")) check.checked = selectedIds.has(ids.get(check.dataset.id));
  }

  /** Selects or clears one word, or with `range` every word between it and the previous click. */
  function select(id, checked, range) {
    const checks = visibleChecks();
    const from = checks.findIndex((check) => check.dataset.id === String(lastSelectedId));
    const to = checks.findIndex((check) => check.dataset.id === String(id));
    const byText = idsByText();
    const ids = range && from >= 0 && to >= 0
      ? checks.slice(Math.min(from, to), Math.max(from, to) + 1).map((check) => byText.get(check.dataset.id))
      : [id];
    for (const item of ids) {
      if (checked) selectedIds.add(item);
      else selectedIds.delete(item);
    }
    lastSelectedId = id;
    syncChecks();
    updateSelectionActions();
  }

  /** Deletes the selected words after confirmation. */
  async function deleteSelected() {
    const ids = [...selectedIds];
    if (!ids.length || !window.confirm(`Delete ${wordCount(ids.length)} from Vocabulary? This cannot be undone.`)) return;
    elements.savedDeleteSelectedButton.disabled = true;
    try {
      const { cards, failed } = await removeFlashcards(ids);
      onCardsChanged(cards);
      // On success the list itself shows the result, so no message stays on the page.
      elements.savedWordsStatus.textContent = failed ? `Could not delete ${wordCount(failed)}. Try again.` : "";
    } catch (error) {
      console.error("Could not delete words:", error);
      elements.savedWordsStatus.textContent = "Could not delete words. Try again.";
    } finally {
      elements.savedDeleteSelectedButton.disabled = false;
    }
  }

  /** Groups the visible words by their saved date. */
  function render() {
    const cards = visibleCards();
    elements.savedWordsGroups.replaceChildren();
    elements.savedWordsCount.textContent = wordCount(state.flashcards.length) + " saved";
    updateSelectionActions();
    if (!cards.length) {
      elements.savedWordsGroups.append(node("p", "vocab-empty", state.flashcards.length
        ? "No words match your search or filter."
        : "No words yet. Add one above, or choose Remember word while reading."));
      return;
    }
    const groups = groupBySavedDay(cards);
    if (!daysInitialized) {
      // First view: only the newest day is open, so the page starts short.
      [...groups.keys()].slice(1).forEach((key) => collapsedDays.add(key));
      daysInitialized = true;
    }
    for (const [key, words] of groups) {
      // A search shows every match, so nothing stays folded while searching.
      const collapsed = !search.trim() && collapsedDays.has(key);
      const group = node("section", "vocab-date-group");
      group.classList.toggle("is-collapsed", collapsed);
      const heading = node("button", "vocab-group-heading");
      heading.type = "button";
      heading.setAttribute("aria-expanded", String(!collapsed));
      heading.append(node("h2", "", displayDay(key)), node("span", "", wordCount(words.length)));
      heading.addEventListener("click", () => {
        const folded = group.classList.toggle("is-collapsed");
        heading.setAttribute("aria-expanded", String(!folded));
        if (folded) collapsedDays.add(key);
        else collapsedDays.delete(key);
      });
      const list = node("div", "vocab-group-list is-tiles");
      for (const card of words) list.append(createTile(card));
      group.append(heading, list);
      elements.savedWordsGroups.append(group);
    }
  }

  elements.savedSearch.addEventListener("input", () => {
    search = elements.savedSearch.value;
    render();
  });
  elements.savedSort.addEventListener("change", () => {
    sort = elements.savedSort.value;
    render();
  });
  elements.savedFilter.addEventListener("change", () => {
    filter = elements.savedFilter.value;
    render();
  });
  elements.savedSelectAllButton.addEventListener("click", () => {
    const cards = visibleCards();
    const everySelected = cards.every((card) => selectedIds.has(card.id));
    for (const card of cards) {
      if (everySelected) selectedIds.delete(card.id);
      else selectedIds.add(card.id);
    }
    syncChecks();
    updateSelectionActions();
  });
  elements.savedDeleteSelectedButton.addEventListener("click", deleteSelected);
  elements.studySavedButton.addEventListener("click", () => {
    const cards = selectedIds.size ? visibleCards().filter((card) => selectedIds.has(card.id)) : visibleCards();
    study.start(cards, selectedIds.size ? "Selected words" : "All saved words", "saved");
  });

  return { render, select, updateSelectionActions };
}
