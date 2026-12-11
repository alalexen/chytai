import { analyzeHebrewMorphology } from "../services/hebrewMorphologyService.js";
import { translateIntoLanguages } from "../services/translationService.js";
import { pickTranslations } from "../utils/languages.js";
import { normalizeHebrewWord } from "../utils/hebrew.js";
import { createSaveDraftController } from "./saveDraftController.js";

/**
 * The panel beside the text: the selected word, its structure (prefixes and base),
 * word and sentence translations, and the Remember button.
 * `getRenderedText()` tells which text is on screen, so late sentence translations of a
 * text that was replaced meanwhile are dropped.
 */
export function createWordPanelController({ elements, translationElements, state, texts, getRenderedText }) {
  let latestSentenceRequest = 0;
  let pendingTranslations = 0;
  const saveDraft = createSaveDraftController({
    elements, translationElements, state, savedTranslations: savedWordTranslations, onChange: () => updateRememberButton(),
  });

  /** Clears translations for a new selection. */
  function setTranslationPlaceholders(scope) {
    Object.values(translationElements[scope]).forEach((element) => {
      element.textContent = "—";
    });
  }

  /** Enables saving only for an active word selection. */
  function updateRememberButton() {
    const word = state.activeWordData?.saveWord?.trim();
    const isSaved = Boolean(word) && state.flashcards.some((card) => card.word === word);

    elements.rememberWordButton.disabled = !word;
    elements.rememberWordButton.classList.toggle("is-saved", isSaved);
    elements.rememberWordButton.textContent = isSaved ? "✓ Saved" : "Remember word";
    elements.rememberWordButton.title = !word
      ? "Select a Hebrew word first"
      : isSaved
        ? "Already in your vocabulary. Click to update it."
        : "Add this word to your vocabulary";
  }

  /** Closes the panel and invalidates pending word requests. */
  function closeWordPanel() {
    state.wordSelectionId += 1;
    latestSentenceRequest += 1;
    state.activeSentence = "";
    state.activeWordData = null;
    elements.wordStructureParts.replaceChildren();
    elements.wordStructureSection.classList.add("hidden");
    elements.wordPanel.classList.add("hidden");
    elements.translationStatus.textContent = "";
    updateRememberButton();
  }

  /** Shows morphology only for the current selected word. */
  async function renderWordStructure(word, selectionId) {
    elements.wordStructureParts.replaceChildren();
    elements.wordStructureSection.classList.add("hidden");

    const analysis = await analyzeHebrewMorphology(word);

    if (selectionId !== state.wordSelectionId || !analysis) {
      return;
    }

    /** Displays one segmentation token without interpreting content as HTML. */
    const appendPart = (tokenText, meaningText, className = "") => {
      const part = document.createElement("span");
      part.className = `word-structure-part ${className}`.trim();

      const token = document.createElement("strong");
      token.className = "word-structure-token";
      token.dir = "rtl";
      token.lang = "he";
      token.textContent = tokenText;

      const meaning = document.createElement("span");
      meaning.className = "word-structure-meaning";
      meaning.textContent = meaningText;

      part.append(token, meaning);
      elements.wordStructureParts.append(part);
    };

    // Only a real prefix split changes the word: otherwise the analysis would just strip vowel marks.
    if (analysis.prefixes?.length) saveDraft.suggest(analysis.baseWord);

    if (analysis.error) {
      appendPart("HebPipe", analysis.error, "base-part");
      elements.wordStructureSection.classList.remove("hidden");
      return;
    }

    if (!analysis.segmented) {
      appendPart(analysis.originalWord, "No segmentation returned", "base-part");
      elements.wordStructureSection.classList.remove("hidden");
      return;
    }

    if (analysis.prefixes.length) {
      analysis.prefixes.forEach((prefix) => {
        appendPart(`${prefix.letter}־`, prefix.meaning, "prefix-part");
      });
      appendPart(analysis.baseWord, "base word", "base-part");
    } else {
      analysis.segments.forEach((segment, index) => {
        appendPart(
          segment,
          index === analysis.segments.length - 1 ? "segment" : "morpheme",
          index === analysis.segments.length - 1 ? "base-part" : "prefix-part",
        );
      });
    }

    elements.wordStructureSection.classList.remove("hidden");
  }

  /** Fetches multilingual translations and ignores stale selections. */
  async function translate(text, scope, selectionId = null, { refresh = false } = {}) {
    if (!text.trim()) {
      return null;
    }

    const isWordTranslation = scope === "word";
    // A newer sentence request makes older, slower responses stale.
    const sentenceRequest = isWordTranslation ? 0 : ++latestSentenceRequest;
    const textAtStart = getRenderedText();
    elements.translationStatus.textContent = "";
    pendingTranslations += 1;
    elements.translateWordButton.disabled = true;
    elements.translateSentenceButton.disabled = true;

    try {
      // Saved words and already translated sentences are answered locally.
      const stored = refresh
        ? null
        : isWordTranslation ? savedWordTranslations(text) : texts.sentenceTranslations(text);
      const translations = stored || await translateIntoLanguages(
        text,
        state.settings.translationLanguages,
        state.settings.translationProvider,
        { refresh },
      );

      if (
        isWordTranslation &&
        selectionId !== null &&
        selectionId !== state.wordSelectionId
      ) {
        return null;
      }
      // Stale: a newer sentence was requested, the selection changed, or another text was opened.
      if (!isWordTranslation && (sentenceRequest !== latestSentenceRequest || textAtStart !== getRenderedText())) {
        return null;
      }

      Object.entries(translations).forEach(([languageCode, translatedText]) => {
        translationElements[scope][languageCode].textContent = translatedText;
      });

      if (Object.keys(translations).length < state.settings.translationLanguages.length) {
        elements.translationStatus.textContent = "Some translations failed. Use Retry translation.";
      }

      if (scope === "sentence" && !stored) texts.sentenceTranslated(text, translations);

      if (isWordTranslation && state.activeWordData?.word === text.trim()) {
        state.activeWordData.translations = translations;
        saveDraft.wordTranslated();
        updateRememberButton();
      }

      return translations;
    } catch (error) {
      console.error("Translation failed:", error);

      if (
        isWordTranslation &&
        selectionId !== null &&
        selectionId !== state.wordSelectionId
      ) {
        return null;
      }

      elements.translationStatus.textContent =
        "Translation failed. Please try again in a moment.";
      return null;
    } finally {
      pendingTranslations -= 1;
      if (pendingTranslations === 0) {
        elements.translateWordButton.disabled = false;
        elements.translateSentenceButton.disabled = false;
      }
    }
  }

  /** A saved word's translations when they cover every enabled language. */
  function savedWordTranslations(text) {
    const card = state.flashcards.find((item) => item.word === text.trim());
    return pickTranslations(card?.translations, state.settings);
  }

  /** Selects a token and displays its word and sentence context. */
  async function activateWord(token, sentence) {
    const word = normalizeHebrewWord(token);

    if (!word) {
      return;
    }

    const selectionId = ++state.wordSelectionId;
    latestSentenceRequest += 1; // a pending sentence translation belongs to the previous selection

    elements.selectedWord.textContent = word;
    state.activeSentence = sentence.trim();
    state.activeWordData = {
      word,
      sentence: state.activeSentence,
      translations: null, // of the selected form, shown in the panel
      saveWord: word, // what Remember stores: the base form once it is known, or the user's choice
      saveTranslations: {},
    };
    saveDraft.start(word);

    elements.selectedSentence.textContent = state.activeSentence;
    elements.reversoLink.href =
      `https://context.reverso.net/translation/hebrew-english/${encodeURIComponent(word)}`;
    updateRememberButton();

    setTranslationPlaceholders("word");
    setTranslationPlaceholders("sentence");
    elements.translationStatus.textContent = "";
    elements.wordPanel.classList.remove("hidden");

    await Promise.all([
      renderWordStructure(word, selectionId),
      translate(word, "word", selectionId),
    ]);
    updateRememberButton();
  }

  /** Clears both translation boxes. */
  function resetTranslations() {
    setTranslationPlaceholders("word");
    setTranslationPlaceholders("sentence");
  }

  return { activateWord, closeWordPanel, resetTranslations, translate, updateRememberButton };
}
