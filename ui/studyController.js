import { node } from "./dom.js";
import { gradeWord } from "../services/studyService.js";
import { LANGUAGE_NAMES, enabledLanguages } from "../utils/languages.js";
import { mergeReviewedCard } from "../utils/savedWords.js";

const RATINGS = new Set(["again", "hard", "good", "easy"]);

/**
 * The Study page: shows one word at a time, reveals its translations and stores the rating.
 * `onReviewed` runs after a rating is saved, so the word list can show the new state.
 */
export function createStudyController({ elements, state, speak, navigate, onReviewed }) {
  let session = null; // { cards, index, rated: Set of card ids, source, returnPage }
  let busy = false;

  /** Renders the current card and hidden answer state. */
  function show() {
    if (!session) return;
    const current = session.cards[session.index];
    elements.studyCard.classList.toggle("hidden", !current);
    elements.studyComplete.classList.toggle("hidden", Boolean(current));
    elements.studyStatus.textContent = "";
    elements.studySource.textContent = session.source;
    if (!current) {
      elements.studyComplete.textContent =
        `Session complete — ${session.rated.size} of ${session.cards.length} words reviewed.`;
      return;
    }
    elements.studyProgressLabel.textContent = `${session.index + 1} of ${session.cards.length}`;
    elements.studyProgress.value = 100 * session.index / session.cards.length;
    elements.studyPrevious.disabled = session.index === 0;
    elements.studyNext.disabled = false;
    elements.studyWord.textContent = current.word;
    elements.studySentence.textContent = current.sentence || "";
    elements.studySentence.classList.toggle("hidden", !current.sentence);
    elements.studyListenSentence.disabled = !current.sentence;
    elements.studyTranslations.replaceChildren();
    for (const lang of enabledLanguages(state.settings)) {
      const row = node("div", "study-translation-row");
      row.append(node("span", "", LANGUAGE_NAMES[lang]), node("strong", "", current.translations?.[lang] || "—"));
      elements.studyTranslations.append(row);
    }
    const rated = session.rated.has(current.id);
    elements.studyAnswer.classList.toggle("hidden", !rated);
    elements.studyReveal.classList.toggle("hidden", rated);
    elements.studyRatingButtons.classList.add("hidden");
    if (rated) elements.studyStatus.textContent = "Already reviewed in this session.";
  }

  /** Starts a session from exactly the requested word set. */
  function start(cards, source, returnPage) {
    if (!cards.length) return;
    session = { cards: [...cards], index: 0, rated: new Set(), source, returnPage };
    show();
    navigate("study");
  }

  /** Persists a study rating before advancing. */
  async function rate(rating) {
    if (busy || !session) return;
    const card = session.cards[session.index];
    if (!card || session.rated.has(card.id)) return;
    busy = true;
    const buttons = elements.studyRatingButtons.querySelectorAll("button");
    buttons.forEach((button) => { button.disabled = true; });
    try {
      const updated = await gradeWord(card.id, rating);
      session.rated.add(card.id);
      state.flashcards = mergeReviewedCard(state.flashcards, updated);
      session.index += 1;
      show();
      onReviewed();
    } catch (error) {
      console.error("Could not record review:", error);
      elements.studyStatus.textContent = "Could not save this review. Please try again.";
    } finally {
      busy = false;
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  /** Shows translations without changing scheduling data. */
  function reveal() {
    if (busy || !session?.cards[session.index]) return;
    elements.studyAnswer.classList.remove("hidden");
    elements.studyReveal.classList.add("hidden");
    elements.studyRatingButtons.classList.remove("hidden");
  }

  /** Navigates between study cards without grading. */
  function move(direction) {
    if (busy || !session) return;
    const next = session.index + direction;
    if (next < 0 || next > session.cards.length) return;
    session.index = next;
    show();
  }

  const speakCurrent = (field) => {
    const text = session?.cards[session.index]?.[field];
    if (text) speak(text);
  };

  elements.studyBack.addEventListener("click", () => navigate(session?.returnPage || "saved"));
  elements.studyReveal.addEventListener("click", reveal);
  elements.studyPrevious.addEventListener("click", () => move(-1));
  elements.studyNext.addEventListener("click", () => move(1));
  elements.studyListenWord.addEventListener("click", () => speakCurrent("word"));
  elements.studyListenSentence.addEventListener("click", () => speakCurrent("sentence"));
  for (const button of elements.studyRatingButtons.querySelectorAll("[data-rating]")) {
    if (!RATINGS.has(button.dataset.rating)) throw new Error("Invalid rating button.");
    button.addEventListener("click", () => rate(button.dataset.rating));
  }

  return { start };
}
