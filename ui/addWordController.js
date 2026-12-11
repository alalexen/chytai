import { saveFlashcard } from "../services/flashcardsService.js";
import { containsHebrew, normalizeHebrewWord } from "../utils/hebrew.js";
import { LANGUAGE_NAMES, enabledLanguages } from "../utils/languages.js";
import { node } from "./dom.js";

const MAX_TRANSLATION_LENGTH = 200;

/**
 * The "Add a word" form of the Vocabulary page: a Hebrew word and its own translations,
 * for words that did not come from a text. `onCardsChanged(cards)` receives the new list.
 */
export function createAddWordController({ elements, state, onCardsChanged }) {
  const inputs = new Map(); // language code → translation input

  /** One translation field per enabled language (the settings may have changed since last time). */
  function buildFields() {
    inputs.clear();
    elements.addWordFields.replaceChildren(...enabledLanguages(state.settings).map((code) => {
      const input = node("input");
      input.type = "text";
      input.lang = code;
      input.maxLength = MAX_TRANSLATION_LENGTH;
      inputs.set(code, input);
      const label = node("label", "", `${LANGUAGE_NAMES[code]} `);
      label.append(input);
      return label;
    }));
  }

  /** Saves the typed word; an existing word is updated with the new translations. */
  async function submit(event) {
    event.preventDefault();
    const word = normalizeHebrewWord(elements.addWordInput.value.trim());
    const translations = Object.fromEntries([...inputs].map(([code, input]) => [code, input.value.trim()]));
    if (!containsHebrew(word)) {
      elements.addWordStatus.textContent = "Enter the word in Hebrew letters.";
      return;
    }
    if (!Object.values(translations).some(Boolean)) {
      elements.addWordStatus.textContent = "Add at least one translation.";
      return;
    }
    const existed = state.flashcards.some((card) => card.word === word);
    elements.addWordButton.disabled = true;
    try {
      onCardsChanged(await saveFlashcard({ word, translations, sentence: "" }));
      elements.addWordStatus.textContent = existed ? "Word updated." : "Word added.";
      elements.addWordForm.reset();
      elements.addWordInput.focus();
    } catch (error) {
      console.error("Could not add word:", error);
      elements.addWordStatus.textContent = "Could not add the word. Check the database and try again.";
    } finally {
      elements.addWordButton.disabled = false;
    }
  }

  elements.addWordDetails.addEventListener("toggle", () => {
    if (!elements.addWordDetails.open) return;
    buildFields();
    elements.addWordStatus.textContent = "";
    elements.addWordInput.focus();
  });
  elements.addWordForm.addEventListener("submit", submit);
}
