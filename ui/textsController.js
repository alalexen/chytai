import { button, node, renameableTitle } from "./dom.js";
import { LANGUAGE_NAMES, enabledLanguages, pickTranslations } from "../utils/languages.js";
import {
  deleteSavedText,
  listSavedTexts,
  loadSessionTexts,
  renameSavedText,
  saveText,
  storeSessionTexts,
} from "../services/textsService.js";
import { defaultTitle, formatDateTime } from "../utils/savedWords.js";

/**
 * Keeps texts read in this session (with their sentence translations) and lets
 * the user store them in the database for later.
 */
export function createTextsController({ elements, state, openText }) {
  let sessionTexts = loadSessionTexts();
  let savedTexts = [];
  let current = null; // session entry shown in the reader

  const savedByText = (text) => savedTexts.find((item) => item.text === text);
  const titleOf = (item) => item.title || defaultTitle(item.text);

  /** Records the text now shown in the reader as the newest session text. */
  function textShown(text) {
    text = text.trim();
    if (!text || current?.text === text) return;
    const existing = sessionTexts.find((item) => item.text === text);
    current = {
      text,
      translations: { ...savedByText(text)?.translations, ...existing?.translations },
      title: existing?.title ?? savedByText(text)?.title,
      addedAt: existing?.addedAt ?? new Date().toISOString(),
    };
    sessionTexts = [current, ...sessionTexts.filter((item) => item !== existing)];
    storeSessionTexts(sessionTexts);
    render();
  }

  /** Remembers a fresh sentence translation; a text already in the database is updated too. */
  function sentenceTranslated(sentence, translations) {
    const key = sentence.trim();
    if (!current || !key) return;
    current.translations[key] = { ...current.translations[key], ...translations };
    storeSessionTexts(sessionTexts);
    if (savedByText(current.text)) persist(current);
    else render();
  }

  /** Stored translations of a sentence in the current text, if they cover every enabled language. */
  function sentenceTranslations(sentence) {
    return pickTranslations(current?.translations[sentence.trim()], state.settings);
  }

  /** Writes a text to the database and replaces its copy in the saved list. */
  async function persist(entry) {
    try {
      const stored = await saveText(entry);
      savedTexts = [stored, ...savedTexts.filter((item) => item.id !== stored.id)];
      elements.savedTextsStatus.textContent = "";
    } catch (error) {
      console.error("Could not save text:", error);
      elements.savedTextsStatus.textContent = "Could not save this text. Check the database and try again.";
    }
    render();
  }

  /** Renames a text wherever it is kept: in this session and, if stored, in the database. */
  async function rename(item, title) {
    const session = sessionTexts.find((entry) => entry.text === item.text);
    if (session) {
      session.title = title;
      storeSessionTexts(sessionTexts);
    }
    const saved = savedByText(item.text);
    if (saved) {
      try {
        const updated = await renameSavedText(saved.id, title);
        savedTexts = savedTexts.map((entry) => (entry.id === updated.id ? updated : entry));
      } catch (error) {
        console.error("Could not rename text:", error);
        elements.savedTextsStatus.textContent = "Could not rename this text. Try again.";
      }
    }
    render();
  }

  async function remove(item) {
    if (!window.confirm("Delete this text from Saved Texts?")) return;
    try {
      await deleteSavedText(item.id);
      savedTexts = savedTexts.filter((saved) => saved.id !== item.id);
    } catch (error) {
      console.error("Could not delete text:", error);
      elements.savedTextsStatus.textContent = "Could not delete this text. Try again.";
    }
    render();
  }

  /** Sentence and translation pairs, in the enabled languages only. */
  function translationsList(translations) {
    const list = node("div", "text-translations hidden");
    const languages = enabledLanguages(state.settings);
    for (const [sentence, byLanguage] of Object.entries(translations)) {
      const original = node("p", "text-translation-source", sentence);
      original.lang = "he";
      original.dir = "rtl";
      const rows = languages.filter((code) => byLanguage[code]).map((code) => {
        const row = node("p", "text-translation-row");
        row.append(node("small", "", LANGUAGE_NAMES[code]), node("span", "", byLanguage[code]));
        return row;
      });
      const pair = node("div", "text-translation-pair");
      pair.append(original, ...rows);
      list.append(pair);
    }
    return list;
  }

  /** One text row: preview, meta, Open/Translations, and the list's own trailing action. */
  function textRow(item, trailingAction) {
    const preview = node("p", "text-preview", item.text);
    preview.lang = "he";
    preview.dir = "rtl";
    const count = Object.keys(item.translations).length;
    const added = item.savedAt || item.addedAt;
    const meta = node("p", "text-meta", [
      added && `Added ${formatDateTime(added)}`,
      `${count} translated ${count === 1 ? "sentence" : "sentences"}`,
    ].filter(Boolean).join(" · "));
    const translations = translationsList(item.translations);

    const actions = node("div", "text-actions");
    actions.append(button("text-button", "Open", () => openText(item.text)));
    if (count) {
      const toggle = button("text-button", "Translations", () => {
        toggle.textContent = translations.classList.toggle("hidden") ? "Translations" : "Hide";
      });
      actions.append(toggle);
    }
    actions.append(trailingAction(item));

    const row = node("article", "text-row");
    row.append(renameableTitle(titleOf(item), (title) => rename(item, title)), preview, meta, actions, translations);
    return row;
  }

  /** Drops texts from this session's list only; stored copies stay in Saved. */
  function forgetSession(removed) {
    if (current && removed.includes(current)) current = null;
    sessionTexts = sessionTexts.filter((item) => !removed.includes(item));
    storeSessionTexts(sessionTexts);
    render();
  }

  const sessionAction = (item) => {
    const remove = button("text-button text-delete", "Remove", () => forgetSession([item]));
    const save = savedByText(item.text)
      ? node("span", "text-saved-mark", "✓ Saved")
      : button("secondary text-save", "Save", (event) => { event.target.disabled = true; persist(item); });
    const group = document.createDocumentFragment();
    group.append(save, remove);
    return group;
  };

  const savedAction = (item) => button("text-button text-delete", "Delete", () => remove(item));

  function renderList(container, items, emptyText, trailingAction) {
    container.replaceChildren(
      ...(items.length ? items.map((item) => textRow(item, trailingAction)) : [node("p", "text-empty", emptyText)]),
    );
  }

  function render() {
    renderList(elements.sessionTextsList, sessionTexts, "Texts you open in Read appear here until you close the tab.", sessionAction);
    renderList(elements.savedTextsList, savedTexts, "No saved texts yet.", savedAction);
  }

  /** Loads stored texts; the session list works even when the database is down. */
  async function load() {
    try {
      savedTexts = await listSavedTexts();
    } catch (error) {
      console.error("Could not load saved texts:", error);
      elements.savedTextsStatus.textContent = "Saved texts are unavailable. Start PostgreSQL and reload.";
    }
    render();
  }

  elements.clearSessionTextsButton.addEventListener("click", () => {
    if (sessionTexts.length && window.confirm("Remove all texts from this session? Saved texts are not affected.")) forgetSession([...sessionTexts]);
  });

  return { currentTitle: () => (current ? titleOf(current) : null), load, render, sentenceTranslated, sentenceTranslations, textShown };
}
