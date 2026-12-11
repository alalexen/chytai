import { button, node } from "./dom.js";
import { gradeWord } from "../services/studyService.js";
import { buildRound, clozeCandidates } from "../utils/cloze.js";
import { enabledLanguages } from "../utils/languages.js";
import { mergeReviewedCard } from "../utils/savedWords.js";

/** First stored translation in the user's enabled languages, or "". */
function hintFor(card, settings) {
  return enabledLanguages(settings).map((code) => card.translations?.[code]).find(Boolean) || "";
}

/**
 * The Trainer page: short exercises on saved words. Answers are graded automatically
 * and feed the same review schedule as the Study page (right = Good, wrong = Again).
 */
export function createTrainerController({ elements, state, speak, onRoundFinished }) {
  let round = null; // { questions, index, correct, missed, pending }

  /** Shows the exercise list and how many questions are ready. */
  function showMenu() {
    round = null;
    elements.trainerSession.classList.add("hidden");
    elements.trainerMenu.classList.remove("hidden");
    elements.trainerStatus.textContent = "";
    const ready = clozeCandidates(state.flashcards).length;
    const playable = buildRound(state.flashcards).length > 0;
    elements.trainerClozeStart.disabled = !playable;
    elements.trainerClozeInfo.textContent = playable
      ? `${ready} ${ready === 1 ? "sentence" : "sentences"} ready`
      : "Save at least two words together with their sentences to play.";
  }

  /** Starts a round of fill-the-blank questions. */
  function startRound() {
    const questions = buildRound(state.flashcards);
    if (!questions.length) return;
    round = { questions, index: 0, correct: 0, missed: [], pending: [] };
    elements.trainerMenu.classList.add("hidden");
    elements.trainerSession.classList.remove("hidden");
    showQuestion();
  }

  /** Leaves the round; answers already given stay recorded. */
  function leaveRound() {
    finishRound(false);
    showMenu();
  }

  /** Refreshes the saved-word list once all answers of the round are stored. */
  function finishRound(showSummaryScreen) {
    const pending = round?.pending.splice(0) || [];
    Promise.allSettled(pending).then(() => { if (pending.length) onRoundFinished(); });
    if (showSummaryScreen) showSummary();
  }

  /** Top row of a round: way back and progress. */
  function createHeader() {
    const header = node("div", "study-card-top");
    const progress = node("progress");
    progress.max = 100;
    progress.value = (100 * round.index) / round.questions.length;
    progress.setAttribute("aria-label", "Round progress");
    const counter = node("div", "study-counter");
    counter.append(node("span", "", `${Math.min(round.index + 1, round.questions.length)} of ${round.questions.length}`), progress);
    header.append(button("text-button", "← Exercises", leaveRound), counter);
    return header;
  }

  /** Draws the current question. */
  function showQuestion() {
    const { card, cloze, options } = round.questions[round.index];
    const sentence = node("p", "trainer-sentence");
    sentence.dir = "rtl";
    sentence.lang = "he";
    const blank = node("span", "cloze-blank", "＿＿＿＿");
    sentence.append(cloze.before, blank, cloze.after);

    const hint = node("p", "trainer-hint hidden", hintFor(card, state.settings) || "No translation saved.");
    const hintButton = button("text-button", "Show hint", () => {
      hint.classList.remove("hidden");
      hintButton.classList.add("hidden");
    });

    const feedback = node("div", "trainer-feedback hidden");
    const optionList = node("div", "trainer-options");
    optionList.dir = "rtl";
    optionList.append(...options.map((word) => {
      const choice = button("trainer-option", word, () => answer(choice, word));
      choice.lang = "he";
      return choice;
    }));

    /** Grades the first choice, reveals the right word and stores the result. */
    function answer(chosen, word) {
      const correct = word === card.word;
      for (const option of optionList.children) {
        option.disabled = true;
        if (option.textContent === card.word) option.classList.add("is-correct");
      }
      if (!correct) chosen.classList.add("is-wrong");
      blank.textContent = cloze.answer;
      blank.classList.add(correct ? "is-correct" : "is-wrong");
      hint.classList.remove("hidden");
      hintButton.classList.add("hidden");

      if (correct) round.correct += 1;
      else round.missed.push(card);
      round.pending.push(grade(card, correct));

      const isLast = round.index === round.questions.length - 1;
      const next = button("", isLast ? "Finish" : "Next", () => {
        round.index += 1;
        if (round.index < round.questions.length) showQuestion();
        else finishRound(true);
      });
      feedback.append(
        node("strong", correct ? "is-correct" : "is-wrong", correct ? "Correct" : "Not quite — the word is highlighted"),
        button("secondary", "Listen", () => speak(card.sentence)),
        next,
      );
      feedback.classList.remove("hidden");
      next.focus();
    }

    elements.trainerSession.replaceChildren(createHeader(), sentence, hintButton, hint, optionList, feedback);
  }

  /** Stores an answer in the review schedule and mirrors it in the saved-word list. */
  async function grade(card, correct) {
    try {
      const updated = await gradeWord(card.id, correct ? "good" : "again");
      state.flashcards = mergeReviewedCard(state.flashcards, updated);
    } catch (error) {
      console.error("Could not record trainer answer:", error);
      elements.trainerStatus.textContent = "Some answers could not be saved.";
    }
  }

  /** Shows the score and the words to practise again. */
  function showSummary() {
    const total = round.questions.length;
    const summary = node("div", "trainer-summary");
    summary.append(node("strong", "trainer-score", `${round.correct} of ${total} correct`));
    if (round.missed.length) {
      summary.append(node("p", "", "Practise these again:"));
      const list = node("ul", "trainer-missed");
      for (const card of round.missed) {
        const item = node("li", "", hintFor(card, state.settings));
        const word = node("strong", "", card.word);
        word.lang = "he";
        item.prepend(word, " — ");
        list.append(item);
      }
      summary.append(list);
    }
    const actions = node("div", "trainer-actions");
    actions.append(button("", "Play again", startRound), button("secondary", "Back to exercises", showMenu));
    summary.append(actions);
    elements.trainerSession.replaceChildren(summary);
  }

  elements.trainerClozeStart.addEventListener("click", startRound);
  return { show: leaveRound };
}
