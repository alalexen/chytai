import { analyzeHebrewMorphology } from "../services/hebrewMorphologyService.js";
import { translateIntoLanguages } from "../services/translationService.js";
import { pickTranslations } from "../utils/languages.js";
import { pageOfSentence, paginateSentences } from "../utils/pagination.js";
import { countChars, countWords } from "../utils/stats.js";
import {
  containsHebrew,
  normalizeHebrewWord,
  splitIntoSentences,
} from "../utils/hebrew.js";

/** Coordinates editable Hebrew text, clickable words and translation. */
export function createReaderController({
  elements,
  translationElements,
  state,
  texts, // remembers texts read in this session and their sentence translations
  onPageShown, // { text, index, words, chars } for a reading page shown for the first time
}) {
  let sentences = [];
  let pageStarts = [0]; // index of the first sentence of every reading page
  let currentPage = 0;
  let shownPages = new Set(); // pages of the current text already counted as read
  let renderedText = "";
  let latestSentenceRequest = 0;
  let pendingTranslations = 0;

  /** Clears translations for a new selection. */
  function setTranslationPlaceholders(scope) {
    Object.values(translationElements[scope]).forEach((element) => {
      element.textContent = "—";
    });
  }

  /** Enables saving only for an active word selection. */
  function updateRememberButton() {
    const word = state.activeWordData?.word?.trim();
    const isSaved = Boolean(word) && state.flashcards.some((card) => card.word === word);

    elements.rememberWordButton.disabled = !word;
    elements.rememberWordButton.classList.toggle("is-saved", isSaved);
    elements.rememberWordButton.textContent = isSaved ? "✓ Saved" : "Remember word";
    elements.rememberWordButton.title = !word
      ? "Select a Hebrew word first"
      : isSaved
        ? "Already in Saved Words. Click to update it."
        : "Save this word to Saved Words";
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

  /** Keeps speech and reader controls synchronized with text content. */
  function updateTextWorkspaceControls() {
    const hasText = elements.editableText.value.trim().length > 0;

    elements.speakButton.disabled = !hasText;
    elements.resumeButton.disabled = !hasText;
    elements.stopButton.disabled = !hasText;
    // "Start reading" belongs to editing; reading is left with the Close button.
    elements.renderButton.classList.toggle("hidden", !hasText || state.readerMode === "reader");

    if (!hasText && state.readerMode !== "edit") {
      setReaderMode("edit");
    }
  }

  /** Switches between editing and interactive Hebrew reading. */
  function setReaderMode(mode) {
    const hasText = elements.editableText.value.trim().length > 0;
    const nextMode = mode === "reader" && hasText ? "reader" : "edit";

    state.readerMode = nextMode;
    const isReaderMode = nextMode === "reader";

    elements.editableText.classList.toggle("hidden", isReaderMode);
    elements.reader.classList.toggle("hidden", !isReaderMode);
    elements.closeReadingButton.classList.toggle("hidden", !isReaderMode);
    elements.renderButton.classList.toggle("hidden", isReaderMode || !hasText);

    if (isReaderMode) {
      renderClickableText();
    } else {
      closeWordPanel();
    }
  }

  /** Shows the reading view centered on the full screen, or back in the page. */
  function setTextWorkspaceExpanded(expanded) {
    state.isTextWorkspaceExpanded = expanded;
    elements.textWorkspace.classList.toggle("is-expanded", expanded);
    elements.resizeTextButton.textContent = expanded ? "✕  Exit full screen" : "Full screen";
  }

  function toggleTextWorkspaceSize() {
    setTextWorkspaceExpanded(!state.isTextWorkspaceExpanded);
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
    const textAtStart = renderedText;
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
      if (!isWordTranslation && (sentenceRequest !== latestSentenceRequest || textAtStart !== renderedText)) {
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
      translations: null,
    };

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

  /** Adds keyboard-accessible Hebrew tokens to the reader, wrapped per sentence. */
  function appendSentence(sentence, index) {
    const tokens = sentence.split(/(\s+)/u);
    const wrapper = document.createElement("span");
    wrapper.className = "reader-sentence";
    wrapper.dataset.sentence = String(index);
    elements.reader.append(wrapper);
    let offset = 0; // character offset of the token inside its sentence

    tokens.forEach((token) => {
      const tokenOffset = offset;
      offset += token.length;

      if (/^\s+$/u.test(token) || !containsHebrew(token)) {
        wrapper.append(document.createTextNode(token));
        return;
      }

      const wordElement = document.createElement("span");
      wordElement.className = "word-token";
      wordElement.tabIndex = 0;
      wordElement.setAttribute("role", "button");
      wordElement.textContent = token;

      /** Marks the reading position and opens the word; speech starts only on Resume. */
      const activate = () => {
        markReadingPosition(index, tokenOffset);
        activateWord(token, sentence);
      };

      wordElement.addEventListener("click", activate);
      wordElement.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          activate();
        }
      });

      wrapper.append(wordElement);
    });
  }

  /** Highlights the sentence where reading will resume (null clears it). */
  function markReadingPosition(index, offset = 0, { scroll = false } = {}) {
    state.speechMark = index === null ? null : { index, offset };
    if (index !== null && pageOfSentence(pageStarts, index) !== currentPage) {
      renderPage(pageOfSentence(pageStarts, index)); // the read-along turns the page
    }
    showReadingPosition(scroll);
  }

  /** Highlights the marked sentence when it is on the page being shown. */
  function showReadingPosition(scroll = false) {
    elements.reader.querySelector(".is-reading-position")?.classList.remove("is-reading-position");
    if (!state.speechMark) return;
    const sentence = elements.reader.querySelector(`[data-sentence="${state.speechMark.index}"]`);
    sentence?.classList.add("is-reading-position");
    if (scroll) sentence?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  /** Shows one reading page and updates the page controls. */
  function renderPage(page) {
    currentPage = page;
    const end = pageStarts[page + 1] ?? sentences.length;
    elements.reader.replaceChildren();
    for (let index = pageStarts[page]; index < end; index += 1) appendSentence(sentences[index], index);
    elements.readerPager.classList.toggle("hidden", pageStarts.length < 2);
    elements.readerPageLabel.textContent = `Page ${page + 1} of ${pageStarts.length}`;
    elements.readerPagePrevious.disabled = page === 0;
    elements.readerPageNext.disabled = page === pageStarts.length - 1;
    if (!shownPages.has(page)) {
      shownPages.add(page);
      const pageText = sentences.slice(pageStarts[page], end).join(" ");
      onPageShown({ text: renderedText, index: page, words: countWords(pageText), chars: countChars(pageText) });
    }
  }

  /** Turns to another page by hand: the word panel closes, the page starts at its top. */
  function turnPage(step) {
    const page = currentPage + step;
    if (page < 0 || page >= pageStarts.length) return;
    closeWordPanel();
    renderPage(page);
    showReadingPosition();
    elements.reader.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  /** Builds an interactive reader from the current editable text. */
  function renderClickableText() {
    const text = elements.editableText.value.trim();
    elements.reader.replaceChildren();
    elements.readerPager.classList.add("hidden");

    if (!text) {
      closeWordPanel();
      updateTextWorkspaceControls();
      return;
    }

    sentences = splitIntoSentences(text);
    pageStarts = paginateSentences(sentences);
    if (text !== renderedText) shownPages = new Set();
    // The same text shown again (e.g. after closing the reader) keeps its page and reading position.
    const sameText = text === renderedText;
    if (!sameText) state.speechMark = null;
    renderedText = text; // the pages being shown belong to this text
    renderPage(state.speechMark ? pageOfSentence(pageStarts, state.speechMark.index) : sameText ? currentPage : 0);
    showReadingPosition();
    updateTextWorkspaceControls();
    texts.textShown(text);
  }

  /** Resets the current reading session without touching saved words. */
  function clear() {
    state.activeSentence = "";
    state.activeWordData = null;
    state.wordSelectionId += 1;
    elements.editableText.value = "";
    markReadingPosition(null);
    renderedText = "";
    setReaderMode("edit");
    setTextWorkspaceExpanded(false);
    setTranslationPlaceholders("word");
    setTranslationPlaceholders("sentence");
    closeWordPanel();
    renderClickableText();
  }

  return {
    clear,
    getSentences: () => sentences,
    markReadingPosition,
    closeWordPanel,
    setReaderMode,
    toggleTextWorkspaceSize,
    translate,
    turnPage,
    updateRememberButton,
    updateTextWorkspaceControls,
  };
}
