import { pageOfSentence, paginateSentences } from "../utils/pagination.js";
import { countChars, countWords } from "../utils/stats.js";
import { containsHebrew, splitIntoSentences } from "../utils/hebrew.js";

/** Coordinates editable Hebrew text, reading pages and clickable words. */
export function createReaderController({
  elements,
  state,
  texts, // remembers the texts read in this session
  wordPanel, // opens the clicked word and closes the panel
  onPageShown, // { text, index, words, chars } for a reading page shown for the first time
}) {
  let sentences = [];
  let pageStarts = [0]; // index of the first sentence of every reading page
  let currentPage = 0;
  let shownPages = new Set(); // pages of the current text already counted as read
  let renderedText = "";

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
      wordPanel.closeWordPanel();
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
        wordPanel.activateWord(token, sentence);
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
    wordPanel.closeWordPanel();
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
      wordPanel.closeWordPanel();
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
    elements.editableText.value = "";
    markReadingPosition(null);
    renderedText = "";
    setReaderMode("edit");
    setTextWorkspaceExpanded(false);
    wordPanel.resetTranslations();
    wordPanel.closeWordPanel();
    renderClickableText();
  }

  return {
    clear,
    getSentences: () => sentences,
    markReadingPosition,
    currentText: () => renderedText,
    setReaderMode,
    toggleTextWorkspaceSize,
    turnPage,
    updateTextWorkspaceControls,
  };
}
