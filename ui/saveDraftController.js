import { translateIntoLanguages } from "../services/translationService.js";
import { LANGUAGE_NAMES, enabledLanguages } from "../utils/languages.js";
import { normalizeHebrewWord } from "../utils/hebrew.js";
import { node } from "./dom.js";

const MAX_TRANSLATION_LENGTH = 200;
const MAX_PREVIEW_LENGTH = 40; // longest selection quoted on the "Use ..." button

/**
 * The "Save as" form of the word panel: the word that will be stored (the base form without
 * prefixes by default) and its translations, which can be edited or taken from the sentence
 * translation before saving. The result lives in `state.activeWordData.saveWord` and `.saveTranslations`.
 * `savedTranslations(word)` gives the stored translations of an already saved word (or null);
 * `onChange()` runs whenever the word to save changes.
 */
export function createSaveDraftController({ elements, translationElements, state, savedTranslations, onChange }) {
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

  /** One row per enabled language: a label and an input for the translation to save. */
  function buildFields() {
    inputs.clear();
    const rows = enabledLanguages(state.settings).map((code) => {
      const input = node("input", "save-draft-input");
      input.type = "text";
      input.maxLength = MAX_TRANSLATION_LENGTH;
      input.lang = code;
      input.setAttribute("aria-label", `${LANGUAGE_NAMES[code]} translation to save`);
      input.addEventListener("input", () => {
        edited = true;
        draft().saveTranslations = { ...draft().saveTranslations, [code]: input.value.trim() };
      });
      inputs.set(code, input);

      const row = node("div", "save-draft-row");
      row.append(node("small", "", LANGUAGE_NAMES[code]), input);
      return row;
    });
    elements.saveTranslationFields.replaceChildren(...rows);
  }

  /** The words highlighted in a sentence translation, widened to whole words and trimmed of punctuation. */
  function selectedWords(source) {
    const selection = window.getSelection();
    if (!selection.rangeCount || selection.isCollapsed) return "";
    const range = selection.getRangeAt(0);
    if (!source.contains(range.commonAncestorContainer)) return "";
    const before = range.cloneRange();
    before.selectNodeContents(source);
    before.setEnd(range.startContainer, range.startOffset);
    const text = source.textContent;
    let start = before.toString().length;
    let end = start + range.toString().length;
    while (start > 0 && !/\s/u.test(text[start - 1])) start -= 1;
    while (end < text.length && !/\s/u.test(text[end])) end += 1;
    return text.slice(start, end).trim().replace(/^\p{P}+|\p{P}+$/gu, "");
  }

  const preview = (text) => (text.length > MAX_PREVIEW_LENGTH ? text.slice(0, MAX_PREVIEW_LENGTH) + "…" : text);

  /** Under each sentence translation: a button that appears while words in it are highlighted. */
  function createSelectionButtons() {
    const buttons = Object.entries(translationElements.sentence).map(([code, source]) => {
      const useButton = node("button", "text-button use-selection-button hidden");
      useButton.type = "button";
      useButton.addEventListener("mousedown", (event) => event.preventDefault()); // keep the highlight
      useButton.addEventListener("click", () => {
        const input = inputs.get(code);
        const text = selectedWords(source);
        if (!input || !text) return;
        input.value = text;
        input.dispatchEvent(new Event("input"));
        window.getSelection().removeAllRanges();
      });
      source.parentElement.append(useButton);
      return { code, source, useButton };
    });
    document.addEventListener("selectionchange", () => {
      for (const { code, source, useButton } of buttons) {
        const text = inputs.has(code) ? selectedWords(source) : "";
        useButton.classList.toggle("hidden", !text);
        if (text) useButton.textContent = `Use “${preview(text)}” as ${LANGUAGE_NAMES[code]} translation`;
      }
    });
  }

  /** Fills the form with translations of the word to save: stored ones, the panel's, or fresh ones. */
  async function loadTranslations() {
    const requestId = ++loadId;
    const word = draft().saveWord;
    edited = false;
    fill({});
    const stored = savedTranslations(word);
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

  createSelectionButtons();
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
