import { saveFlashcard } from "../services/flashcardsService.js";

/** Keeps the reader's Remember word action independent of the vocabulary pages. */
export function createWordSaveController({ elements, state, wordPanel, onChanged, reloadVocabulary }) {
  /** Saves the selected word and notifies vocabulary screens. */
  async function rememberActiveWord() {
    const data = state.activeWordData;
    if (!data?.word) return;
    // The database may have been down at page load; try to connect again before giving up.
    if (!state.vocabularyReady && !(await reloadVocabulary())) {
      elements.translationStatus.textContent =
        "Saved Words is unavailable. Check the database connection and reload.";
      return;
    }

    const selectionId = state.wordSelectionId;
    elements.rememberWordButton.disabled = true;
    elements.rememberWordButton.textContent = "Saving…";
    try {
      if (!data.translations) {
        const translations = await wordPanel.translate(data.word, "word", selectionId);
        if (!translations) throw new Error("Translations could not be loaded.");
        data.translations = translations;
      }
      if (selectionId !== state.wordSelectionId) return;
      state.flashcards = await saveFlashcard({
        word: data.word,
        translations: data.translations,
        sentence: data.sentence || "",
      });
      onChanged();
      elements.translationStatus.textContent = "";
    } catch (error) {
      console.error("Could not save word:", error);
      elements.translationStatus.textContent = "Could not save this word. Try again.";
    } finally {
      wordPanel.updateRememberButton();
    }
  }

  return { rememberActiveWord };
}
