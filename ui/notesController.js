import { button, node, renameableTitle } from "./dom.js";
import { createNote, deleteNote, listNotes, renameNote } from "../services/notesService.js";
import { collapseWhitespace } from "../utils/hebrew.js";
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

  async function rename(note, title) {
    try {
      const updated = await renameNote(note.id, title);
      notes = notes.map((item) => (item.id === updated.id ? updated : item));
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

  /** One note: its name, when it was added and from which text, the passage, actions. */
  function noteRow(note) {
    const source = note.source ? ` · from “${note.source}”` : "";
    const body = node("p", "note-body", note.text);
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
