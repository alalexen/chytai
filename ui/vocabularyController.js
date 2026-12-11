import { createAddWordController } from "./addWordController.js";
import { createCalendarController } from "./calendarController.js";
import { createSavedWordsController } from "./savedWordsController.js";
import { createStudyController } from "./studyController.js";
import { createWordCards } from "./wordCards.js";

/** Wires the saved-word pages together: list, calendar with day view, and Study. */
export function createVocabularyController({ elements, state, speak, navigate }) {
  const selectedIds = new Set(); // words chosen for Study or deletion

  /** Replaces the cached saved words and refreshes every screen that shows them. */
  function updateCards(cards) {
    state.flashcards = cards;
    const available = new Set(cards.map((card) => card.id));
    for (const id of selectedIds) if (!available.has(id)) selectedIds.delete(id);
    savedWords.render();
    calendar.render();
  }

  /** Displays database problems in the vocabulary views. */
  function showError(message) {
    elements.savedWordsStatus.textContent = message;
    elements.calendarStatus.textContent = message;
  }

  const study = createStudyController({ elements, state, speak, navigate, onReviewed: () => savedWords.render() });
  const wordCards = createWordCards({
    state,
    speak,
    selectedIds,
    onSelect: (id, checked, range) => savedWords.select(id, checked, range),
    onCardsChanged: updateCards,
    showStatus: (message) => { elements.savedWordsStatus.textContent = message; },
  });
  const savedWords = createSavedWordsController({
    elements, state, selectedIds, createTile: wordCards.createTile, study, onCardsChanged: updateCards,
  });
  createAddWordController({ elements, state, onCardsChanged: updateCards });
  const calendar = createCalendarController({
    elements, state, createRow: wordCards.createRow, study, navigate,
  });

  savedWords.render();
  calendar.render();
  return { updateCards, showError };
}
