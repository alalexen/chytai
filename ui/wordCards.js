import { node } from "./dom.js";
import { removeFlashcard } from "../services/flashcardsService.js";
import { LANGUAGE_NAMES, enabledLanguages } from "../utils/languages.js";

/**
 * Builds the saved-word views shared by the word list (tiles) and a day's list (rows):
 * translations with Delete, a selection checkbox and a listen button.
 * `selectedIds` is the set of words chosen for Study or deletion; `onSelect(id, checked, range)` runs
 * when a checkbox is clicked (`range` is true with Shift held);
 * `onCardsChanged(cards)` receives the list after a deletion; `showStatus(text)` reports it.
 */
export function createWordCards({ state, speak, selectedIds, onSelect, onCardsChanged, showStatus }) {
  const meaningOf = (card) =>
    enabledLanguages(state.settings).map((code) => card.translations?.[code]).find(Boolean) || "—";

  /** Builds expandable translations and deletion controls. */
  function translationsPanel(card) {
    const panel = node("div", "vocab-expanded hidden");
    panel.id = "word-details-" + card.id;
    const grid = node("div", "vocab-translations");
    for (const language of enabledLanguages(state.settings)) {
      const item = node("div", "vocab-translation");
      item.append(node("small", "", LANGUAGE_NAMES[language]), node("span", "", card.translations?.[language] || "—"));
      grid.append(item);
    }
    const deleteButton = node("button", "secondary vocab-delete", "Delete word");
    deleteButton.type = "button";
    deleteButton.addEventListener("click", async () => {
      if (!window.confirm(`Delete "${card.word}" from Vocabulary?`)) return;
      deleteButton.disabled = true;
      try {
        onCardsChanged(await removeFlashcard(card.id));
        showStatus(""); // the list itself shows the result
      } catch (error) {
        console.error("Could not delete word:", error);
        showStatus("Could not delete word. Try again.");
        deleteButton.disabled = false;
      }
    });
    panel.append(grid, deleteButton);
    return panel;
  }

  /** Checkbox that adds a word to the selection; Shift-click selects everything since the last click. */
  function createSelectCheck(card) {
    const check = node("input", "vocab-check");
    check.type = "checkbox";
    check.dataset.id = card.id;
    check.checked = selectedIds.has(card.id);
    check.setAttribute("aria-label", "Select " + card.word);
    check.addEventListener("click", (event) => onSelect(card.id, check.checked, event.shiftKey));
    return check;
  }

  /** Button that reads the Hebrew word aloud. */
  function createListenButton(card) {
    const listen = node("button", "vocab-icon-button", "♪");
    listen.type = "button";
    listen.title = "Listen to " + card.word;
    listen.setAttribute("aria-label", listen.title);
    listen.addEventListener("click", () => speak(card.word));
    return listen;
  }

  /** The Hebrew word, right to left. */
  function hebrewWord(card) {
    const word = node("strong", "vocab-hebrew", card.word);
    word.dir = "rtl";
    word.lang = "he";
    return word;
  }

  /** Renders one saved word with its sentence, time and an Open button for the details. */
  function createRow(card) {
    const article = node("article", "vocab-row");
    const top = node("div", "vocab-row-main");
    const term = node("div", "vocab-term");
    term.append(hebrewWord(card), node("span", "vocab-meaning", meaningOf(card)));
    const sentence = node("p", "vocab-sentence", card.sentence || "No example sentence saved");
    if (card.sentence) { sentence.lang = "he"; sentence.dir = "rtl"; }
    const context = node("div", "vocab-context");
    context.append(sentence);
    const when = node("span", "vocab-timestamp");
    const date = new Date(card.savedAt || "");
    when.textContent = Number.isNaN(date.getTime())
      ? "Date unknown"
      : date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    const actions = node("div", "vocab-row-actions");
    const open = node("button", "secondary vocab-open", "Open");
    open.type = "button";
    open.setAttribute("aria-expanded", "false");
    open.setAttribute("aria-controls", "word-details-" + card.id);
    const panel = translationsPanel(card);
    open.addEventListener("click", () => {
      const expanded = !panel.classList.toggle("hidden");
      open.setAttribute("aria-expanded", String(expanded));
      open.textContent = expanded ? "Close" : "Open";
    });
    actions.append(createListenButton(card), open);
    top.append(term, context, when, actions);
    article.append(top, panel);
    return article;
  }

  /** One compact tile: word and first translation; clicking it opens the details in place. */
  function createTile(card) {
    const tile = node("article", "vocab-tile");
    const face = node("button", "vocab-tile-face");
    face.type = "button";
    face.setAttribute("aria-expanded", "false");
    face.setAttribute("aria-controls", "word-details-" + card.id);
    face.append(hebrewWord(card), node("span", "vocab-meaning", meaningOf(card)));

    // Details: the translations panel (with Delete) plus the sentence and a listen button.
    const details = node("div", "vocab-tile-details hidden");
    const panel = translationsPanel(card);
    panel.classList.remove("hidden");
    const extras = node("div", "vocab-tile-extras");
    if (card.sentence) {
      const sentence = node("p", "vocab-sentence", card.sentence);
      sentence.lang = "he";
      sentence.dir = "rtl";
      extras.append(sentence);
    }
    extras.append(createListenButton(card));
    details.append(extras, panel);

    face.addEventListener("click", () => {
      const open = details.classList.toggle("hidden") === false;
      tile.classList.toggle("is-open", open);
      face.setAttribute("aria-expanded", String(open));
    });
    tile.append(createSelectCheck(card), face, details);
    return tile;
  }

  return { createRow, createTile };
}
