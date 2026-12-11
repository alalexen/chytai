import { translateIntoLanguages } from "../services/translationService.js";
import { LANGUAGE_NAMES, enabledLanguages, pickTranslations } from "../utils/languages.js";
import { normalizeHebrewWord } from "../utils/hebrew.js";
import { node } from "./dom.js";

/**
 * The "Save as" form of the word panel: the word that will be stored (the base form without
 * prefixes by default) and its translations, which can be edited or taken from the sentence
 * translation before saving. The result lives in `state.activeWordData.saveWord` and `.saveTranslations`.
 * `onChange()` runs whenever the word to save changes.
 */
export function createSaveDraftController({ elements, translationElements, state, onChange }) {
  let loadId = 0; // a newer word makes older, slower translations stale
  let edited = false; // the user typed a translation: do not overwrite it
  let wordTouched = false; // the user chose the word: do not replace it with the suggestion
  const inputs = new Map(); // language code → translation input

  const draft = () => state.activeWordData;

  /** Puts translations into the form and the draft. */
  function fill(translations) {
    draft().saveTranslations = { ...translations };
    for (const [code, input] of inputs) input.value = translations[code] || "";
  }

  /** One row per enabled language: an input and a button taking the selected sentence-translation text. */
  function buildFields() {
    inputs.clear();
    const rows = enabledLanguages(state.settings).map((code) => {
      const input = node("input", "save-draft-input");
      input.type = "text";
      input.maxLength = 200;
      input.lang = code;
      input.setAttribute("aria-label", `${LANGUAGE_NAMES[code]} translation to save`);
      input.addEventListener("input", () => {
        edited = true;
        draft().saveTranslations = { ...draft().saveTranslations, [code]: input.value.trim() };
      });
      inputs.set(code, input);

      const fromSentence = node("button", "text-button", "Use selection");
      fromSentence.type = "button";
      fromSentence.title = "Highlight words in the sentence translation below, then click";
      fromSentence.addEventListener("mousedown", (event) => event.preventDefault()); // keep the text selection
      fromSentence.addEventListener("click", () => takeFromSentence(code, input));

      const row = node("div", "save-draft-row");
      row.append(node("small", "", LANGUAGE_NAMES[code]), input, fromSentence);
      return row;
    });
    elements.saveTranslationFields.replaceChildren(...rows);
  }

  /** Copies the text selected inside the sentence translation of `code` into its input. */
  function takeFromSentence(code, input) {
    const selection = window.getSelection();
    const source = translationElements.sentence[code];
    const text = selection?.toString().trim();
    if (!text || !selection.anchorNode || !source.contains(selection.anchorNode)) {
      elements.translationStatus.textContent = source.textContent.trim() === "—"
        ? "Press Translate sentence first, then highlight the words you need in its translation."
        : "Highlight the words you need in the sentence translation below with the mouse, then press Use selection.";
      return;
    }
    elements.translationStatus.textContent = "";
    input.value = text;
    input.dispatchEvent(new Event("input"));
  }

  /** Fills the form with translations of the word to save: stored ones, the panel's, or fresh ones. */
  async function loadTranslations() {
    const requestId = ++loadId;
    const word = draft().saveWord;
    edited = false;
    fill({});
    const stored = pickTranslations(state.flashcards.find((card) => card.word === word)?.translations, state.settings);
    if (stored) return fill(stored);
    if (word === draft().word) {
      if (draft().translations) fill(draft().translations); // else wordTranslated() fills it later
      return;
    }
    try {
      const translations = await translateIntoLanguages(word, state.settings.translationLanguages, state.settings.translationProvider);
      if (requestId === loadId && !edited) fill(translations);
    } catch (error) {
      console.error("Could not translate the word to save:", error);
    }
  }

  /** Starts a new draft for a freshly selected word. */
  function start(word) {
    wordTouched = false;
    draft().saveWord = word;
    elements.saveWordInput.value = word;
    buildFields();
    loadTranslations();
  }

  /** Replaces the word to save with its base form, unless the user already chose a word. */
  function suggest(baseWord) {
    if (wordTouched || !baseWord || baseWord === draft().saveWord) return;
    draft().saveWord = baseWord;
    elements.saveWordInput.value = baseWord;
    loadTranslations();
    onChange();
  }

  /** The panel's word translation arrived: use it when it is the word being saved and untouched. */
  function wordTranslated() {
    if (!edited && draft().saveWord === draft().word) fill(draft().translations);
  }

  elements.saveWordInput.addEventListener("change", () => {
    if (!draft()) return;
    const word = normalizeHebrewWord(elements.saveWordInput.value.trim());
    wordTouched = true;
    draft().saveWord = word || draft().word;
    elements.saveWordInput.value = draft().saveWord;
    loadTranslations();
    onChange();
  });

  return { start, suggest, wordTranslated };
}
