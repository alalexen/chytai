import { initializeFlashcards } from "./services/flashcardsService.js";
import { loadSettings } from "./services/settingsService.js";
import { elements, translationElements } from "./ui/elements.js";
import { fetchReadWordsByDay, recordReadPage } from "./services/readingService.js";
import { createActivityTracker } from "./ui/activityTracker.js";
import { createImageController } from "./ui/imageController.js";
import { createNavigationController } from "./ui/navigationController.js";
import { createNotesController } from "./ui/notesController.js";
import { createProgressController } from "./ui/progressController.js";
import { createReaderController } from "./ui/readerController.js";
import { createSettingsController } from "./ui/settingsController.js";
import { createTextsController } from "./ui/textsController.js";
import { createSpeechController } from "./ui/speechController.js";
import { createThemeController } from "./ui/themeController.js";
import { createTrainerController } from "./ui/trainerController.js";
import { initializeSessionTimer } from "./ui/sessionTimer.js";
import { createVocabularyController } from "./ui/vocabularyController.js";
import { createWordPanelController } from "./ui/wordPanelController.js";
import { createWordSaveController } from "./ui/wordSaveController.js";

const state = {
  selectedImage: null,
  imageBatch: [], // photos chosen together; recognized one after another (empty for a single photo)
  originalImage: null,
  previewUrl: "",
  cropSelection: null,
  isCropping: false,
  cropDragStart: null,
  activeSentence: "",
  activeWordData: null,
  wordSelectionId: 0,
  readerMode: "edit",
  speechMark: null, // {index, offset}: sentence where Resume starts, set by clicking a word or by stopping
  isTextWorkspaceExpanded: false,
  settings: loadSettings(),
  flashcards: [],
  readWordsByDay: {}, // words on newly read pages per day, for the calendar
  vocabularyReady: false,
};

/** Shows a saved text or note in the reader. Called on click only, after everything below exists. */
function openTextInReader(text) {
  speech.stop(); // never keep reading the previous text
  elements.editableText.value = text;
  navigation.show("read");
  reader.setReaderMode("reader");
}

const texts = createTextsController({ elements, state, openText: openTextInReader });
// Which counted activity a page belongs to; other pages are not timed.
const ACTIVITY_MODES = { read: "read", study: "study", trainer: "trainer" };
const activity = createActivityTracker({ getMode: () => ACTIVITY_MODES[navigation.current()] ?? null });
const wordPanel = createWordPanelController({
  elements,
  translationElements,
  state,
  texts,
  getRenderedText: () => reader.currentText(), // resolved on use: the reader is created next
});
const reader = createReaderController({
  elements,
  state,
  texts,
  wordPanel,
  onPageShown(page) {
    activity.addRead(page);
    recordReadPage(page).catch((error) => console.error("Could not record read page:", error));
  },
});
const speech = createSpeechController({ elements, state, reader });
const image = createImageController({ elements, state, reader, onScanned: activity.addScanned });
createThemeController({ elements, state });
const settings = createSettingsController({
  elements,
  state,
  // Saved-word views show only the enabled languages, so redraw them after a change.
  onSaved: () => {
    vocabulary.updateCards(state.flashcards);
    texts.render();
  },
});

const navigation = createNavigationController({
  elements,
  onLeaveRead: wordPanel.closeWordPanel,
  onShow(view) {
    if (view === "progress") {
      activity.flush().then(progress.load); // so the page includes what was just done
    }
    if (view === "trainer") trainer.show();
    if (view === "calendar") {
      fetchReadWordsByDay()
        .then((days) => {
          state.readWordsByDay = days;
          vocabulary.updateCards(state.flashcards);
        })
        .catch((error) => console.error("Could not load read pages:", error));
    }
  },
});

const vocabulary = createVocabularyController({
  elements,
  state,
  speak: speech.speak,
  navigate: navigation.show,
});

const progress = createProgressController({ elements });
const notes = createNotesController({
  elements,
  getSourceTitle: texts.currentTitle,
  openText: openTextInReader,
});
const trainer = createTrainerController({
  elements,
  state,
  speak: speech.speak,
  onRoundFinished: () => vocabulary.updateCards(state.flashcards),
});

const savedWord = createWordSaveController({
  elements,
  state,
  wordPanel,
  onChanged: () => vocabulary.updateCards(state.flashcards),
  reloadVocabulary: loadVocabulary, // hoisted function declaration
});

/** Resets transient reader and OCR state without touching saved vocabulary. */
function clearApp() {
  speech.stop();
  image.clear();
  reader.clear();
}

// Bind existing OCR, speech, navigation, and settings actions in one composition root.
elements.imageInput.addEventListener("change", image.handleFileSelection);
elements.useFullImageButton.addEventListener("click", image.useFullImage);
elements.cropImageButton.addEventListener("click", image.enterCropMode);
elements.applyCropButton.addEventListener("click", image.applyImageCrop);
elements.resetCropButton.addEventListener("click", image.resetCropSelection);
elements.cancelCropButton.addEventListener("click", image.cancelCrop);
elements.imagePreviewFrame.addEventListener("pointerdown", image.startCropDrag);
elements.imagePreviewFrame.addEventListener("pointermove", image.moveCropDrag);
elements.imagePreviewFrame.addEventListener("pointerup", image.endCropDrag);
elements.imagePreviewFrame.addEventListener("pointercancel", image.endCropDrag);
elements.recognizeButton.addEventListener("click", image.runOcr);

elements.loadPasteButton.addEventListener("click", () => {
  const text = elements.pasteText.value.trim();
  if (!text) {
    elements.pasteText.focus();
    return;
  }
  speech.stop();
  elements.editableText.value = text;
  reader.setReaderMode("reader");
  reader.updateTextWorkspaceControls();
  elements.pasteText.value = "";
  document.querySelector(".reader-card")?.scrollIntoView({ block: "start", behavior: "smooth" });
});

elements.renderButton.addEventListener("click", () => reader.setReaderMode("reader"));
elements.closeReadingButton.addEventListener("click", () => reader.setReaderMode("edit"));
elements.resizeTextButton.addEventListener("click", reader.toggleTextWorkspaceSize);
// In full screen, a click on the empty margin around the text exits as well.
elements.textWorkspace.addEventListener("click", (event) => {
  if (state.isTextWorkspaceExpanded && event.target === elements.textWorkspace) {
    reader.toggleTextWorkspaceSize();
  }
});
elements.editableText.addEventListener("input", reader.updateTextWorkspaceControls);
elements.readerPagePrevious.addEventListener("click", () => reader.turnPage(-1));
elements.readerPageNext.addEventListener("click", () => reader.turnPage(1));

elements.speakButton.addEventListener("click", () => speech.readFrom(0));
elements.resumeButton.addEventListener("click", speech.resume);
elements.stopButton.addEventListener("click", speech.stop);
elements.speakWordButton.addEventListener("click", () => speech.speak(elements.selectedWord.textContent));
elements.speakSentenceButton.addEventListener("click", () => speech.speak(state.activeSentence));
elements.rememberWordButton.addEventListener("click", savedWord.rememberActiveWord);

elements.translateWordButton.addEventListener("click", () => {
  wordPanel.translate(elements.selectedWord.textContent, "word", state.wordSelectionId, { refresh: true });
});
elements.translateSentenceButton.addEventListener("click", () => {
  wordPanel.translate(state.activeSentence, "sentence");
});

elements.closeWordPanelButton.addEventListener("click", wordPanel.closeWordPanel);
elements.clearButton.addEventListener("click", clearApp);

elements.openSettingsButton.addEventListener("click", settings.open);
elements.closeSettingsButton.addEventListener("click", settings.close);
elements.saveSettingsButton.addEventListener("click", settings.save);
[
  elements.settingsTranslationProvider,
  elements.settingsOcrEngine,
  elements.settingsVoiceSelect,
  ...elements.translationLanguageInputs,
].forEach((control) => control.addEventListener("change", settings.updateSaveButton));

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  // Settings close first; Esc always leaves full screen in one press, otherwise it closes the word panel.
  if (settings.isOpen()) settings.close();
  else if (state.isTextWorkspaceExpanded) reader.toggleTextWorkspaceSize();
  else wordPanel.closeWordPanel();
});

speech.watchVoiceChanges();
settings.applyTranslationLanguageVisibility();
speech.initializeVoiceSelector();
initializeSessionTimer(elements.sessionTimer);
reader.setReaderMode("edit");
reader.updateTextWorkspaceControls();

/** Loads saved words; returns false when the database is unavailable. */
async function loadVocabulary() {
  try {
    const cards = await initializeFlashcards();
    state.vocabularyReady = true;
    vocabulary.showError("");
    vocabulary.updateCards(cards);
    wordPanel.updateRememberButton();
    return true;
  } catch (error) {
    console.error("Could not load saved words:", error);
    vocabulary.showError("Saved Words is unavailable. Start PostgreSQL and reload. Existing browser cards are preserved.");
    return false;
  }
}

loadVocabulary();
texts.load();
notes.load();
