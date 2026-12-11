import { button, node, renameableTitle } from "./dom.js";
import { createNote, deleteNote, listNotes, updateNote } from "../services/notesService.js";
import { collapseWhitespace } from "../utils/hebrew.js";
import { MARK_COLORS, applyMark, splitByMarks } from "../utils/noteMarks.js";
import { formatDateTime } from "../utils/savedWords.js";

const FEEDBACK_MS = 1500;
const MARGIN = 8;

/** The text selected in the reader or the editor, with a rectangle to place a button by. */
function readSelection(elements) {
  const editor = elements.editableText;
  if (document.activeElement === editor && editor.selectionStart !== editor.selectionEnd) {
    const box = editor.getBoundingClientRect();
    const text = editor.value.slice(editor.selectionStart, editor.selectionEnd);
    return { text: collapseWhitespace(text), rect: { left: box.left + 12, top: box.bottom - 56, bottom: box.bottom - 12 } };
  }
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!elements.reader.contains(range.commonAncestorContainer)) return null;
  return { text: collapseWhitespace(selection.toString()), rect: range.getBoundingClientRect() };
}

/**
 * Notes: passages selected while reading. A floating button appears next to a selection
 * and saves it; the Notes page lists, renames, reopens and deletes them.
 */
export function createNotesController({ elements, getSourceTitle, openText }) {
  let notes = [];
  let feedbackTimer = 0;

  /** Shows the "add to Notes" button by the current selection, or hides it. */
  function updateButton() {
    const selection = readSelection(elements);
    elements.saveNoteButton.classList.toggle("hidden", !selection?.text);
    if (!selection?.text) return;
    const { rect } = selection;
    const width = elements.saveNoteButton.offsetWidth;
    const height = elements.saveNoteButton.offsetHeight;
    const below = rect.bottom + MARGIN;
    const top = below + height > window.innerHeight ? Math.max(MARGIN, rect.top - height - MARGIN) : below;
    elements.saveNoteButton.style.top = `${top}px`;
    elements.saveNoteButton.style.left = `${Math.min(Math.max(MARGIN, rect.left), window.innerWidth - width - MARGIN)}px`;
  }

  /** Briefly shows the result on the button itself. */
  function flash(label) {
    elements.saveNoteButton.textContent = label;
    window.clearTimeout(feedbackTimer);
    feedbackTimer = window.setTimeout(() => {
      elements.saveNoteButton.textContent = "Add to Notes";
      elements.saveNoteButton.disabled = false;
      window.getSelection()?.removeAllRanges();
      updateButton();
    }, FEEDBACK_MS);
  }

  /** Saves the current selection as a note. */
  async function addSelection() {
    const text = readSelection(elements)?.text;
    if (!text) return;
    elements.saveNoteButton.disabled = true;
    try {
      notes = [await createNote({ text, source: getSourceTitle() }), ...notes];
      render();
      flash("✓ Added to Notes");
    } catch (error) {
      console.error("Could not save note:", error);
      flash("Could not save");
    }
  }

  /** Swaps a note for its updated copy. */
  function replaceNote(updated) {
    notes = notes.map((item) => (item.id === updated.id ? updated : item));
  }

  async function rename(note, title) {
    try {
      replaceNote(await updateNote(note.id, { title }));
    } catch (error) {
      console.error("Could not rename note:", error);
      elements.notesStatus.textContent = "Could not rename this note. Try again.";
    }
    render();
  }

  async function remove(note) {
    if (!window.confirm("Delete this note?")) return;
    try {
      await deleteNote(note.id);
      notes = notes.filter((item) => item.id !== note.id);
    } catch (error) {
      console.error("Could not delete note:", error);
      elements.notesStatus.textContent = "Could not delete this note. Try again.";
    }
    render();
  }

  /** Draws the passage with its coloured underlines. */
  function fillBody(body, note) {
    body.replaceChildren(...splitByMarks(note.text, note.marks).map(({ text, color }) => {
      if (!color) return document.createTextNode(text);
      return node("span", `note-mark mark-${color}`, text);
    }));
  }

  /** The highlighted part of a passage as character offsets, trimmed of spaces; null if none. */
  function selectedRange(body, text) {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (!body.contains(range.commonAncestorContainer)) return null;
    const before = range.cloneRange();
    before.selectNodeContents(body);
    before.setEnd(range.startContainer, range.startOffset);
    const rawStart = before.toString().length;
    const chosen = text.slice(rawStart, rawStart + range.toString().length);
    const start = rawStart + chosen.length - chosen.trimStart().length;
    const end = rawStart + chosen.trimEnd().length;
    return end > start ? { start, end } : null;
  }

  /** Underlines the highlighted words in a colour, or clears underlines there when `color` is null. */
  async function markSelection(note, body, color) {
    const range = selectedRange(body, note.text);
    if (!range) {
      elements.notesStatus.textContent = "Highlight some words in the note first, then pick a colour.";
      return;
    }
    elements.notesStatus.textContent = "";
    try {
      note.marks = (await updateNote(note.id, { marks: applyMark(note.marks, range.start, range.end, color) })).marks;
      fillBody(body, note);
      window.getSelection().removeAllRanges();
    } catch (error) {
      console.error("Could not underline the note:", error);
      elements.notesStatus.textContent = "Could not save the underline. Try again.";
    }
  }

  /** Colour buttons that underline the highlighted words, and one that removes underlines. */
  function markTools(note, body) {
    const tools = node("div", "mark-tools");
    tools.append(node("small", "", "Underline selection"));
    for (const color of MARK_COLORS) {
      const swatch = button(`mark-swatch mark-${color}`, "", () => markSelection(note, body, color));
      swatch.setAttribute("aria-label", `Underline in ${color}`);
      swatch.title = `Underline in ${color}`;
      tools.append(swatch);
    }
    tools.append(button("text-button", "Clear", () => markSelection(note, body, null)));
    // Pressing a button must not clear the highlighted words it is about to use.
    tools.addEventListener("mousedown", (event) => event.preventDefault());
    return tools;
  }

  /** One note: its name, when it was added and from which text, the passage, actions. */
  function noteRow(note) {
    const source = note.source ? ` · from “${note.source}”` : "";
    const body = node("p", "note-body");
    fillBody(body, note);
    body.lang = "he";
    body.dir = "rtl";
    const actions = node("div", "text-actions");
    actions.append(
      button("text-button", "Open in Read", () => openText(note.text)),
      button("text-button text-delete", "Delete", () => remove(note)),
    );
    const row = node("article", "text-row note-row");
    row.append(
      renameableTitle(note.title, (title) => rename(note, title)),
      body,
      markTools(note, body),
      node("p", "text-meta", `Added ${formatDateTime(note.savedAt)}${source}`),
      actions,
    );
    return row;
  }

  function render() {
    elements.notesList.replaceChildren(
      ...(notes.length
        ? notes.map(noteRow)
        : elements.notesStatus.textContent ? [] : [node("p", "text-empty", "You haven’t added any notes yet.")]),
    );
  }

  /** Loads stored notes. */
  async function load() {
    try {
      notes = await listNotes();
      elements.notesStatus.textContent = "";
    } catch (error) {
      console.error("Could not load notes:", error);
      elements.notesStatus.textContent = "Notes are unavailable. Start PostgreSQL and reload.";
    }
    render();
  }

  // A press on the button must not clear the selection it is about to save.
  elements.saveNoteButton.addEventListener("mousedown", (event) => event.preventDefault());
  elements.saveNoteButton.addEventListener("click", addSelection);
  document.addEventListener("selectionchange", updateButton);
  elements.editableText.addEventListener("select", updateButton);
  elements.editableText.addEventListener("blur", updateButton);
  window.addEventListener("scroll", updateButton, { passive: true, capture: true });
  window.addEventListener("resize", updateButton);

  return { load };
}
