import { node } from "./dom.js";
import { displayDay, filterSavedCards, groupBySavedDay, wordCount } from "../utils/savedWords.js";

/** The Saved Words page: search, sort, filter, words grouped by day, and starting Study. */
export function createSavedWordsController({ elements, state, selectedIds, createTile, study }) {
  let search = "";
  let sort = "newest";
  let filter = "all";
  const collapsedDays = new Set(); // days the user folded in the list
  let daysInitialized = false;

  const visibleCards = () => filterSavedCards(state.flashcards, { search, filter, sort });

  /** Reflects the current selection in the study action. */
  function updateStudyButton() {
    const count = selectedIds.size;
    elements.studySavedButton.textContent = count ? `Study selected (${count})` : "Study saved words";
    elements.studySavedButton.disabled = state.flashcards.length === 0;
  }

  /** Groups the visible words by their saved date. */
  function render() {
    const cards = visibleCards();
    elements.savedWordsGroups.replaceChildren();
    elements.savedWordsCount.textContent = wordCount(state.flashcards.length) + " saved";
    updateStudyButton();
    if (!cards.length) {
      elements.savedWordsGroups.append(node("p", "vocab-empty", state.flashcards.length
        ? "No words match your search or filter."
        : "No saved words yet. Go to Read and choose Remember word."));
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
  elements.studySavedButton.addEventListener("click", () => {
    const cards = selectedIds.size ? visibleCards().filter((card) => selectedIds.has(card.id)) : visibleCards();
    study.start(cards, selectedIds.size ? "Selected words" : "All saved words", "saved");
  });

  return { render, updateStudyButton };
}
