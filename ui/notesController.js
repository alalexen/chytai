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

/** Puts a floating element just below a rectangle (above it when there is no room), inside the window. */
function placeNear(element, rect) {
  const below = rect.bottom + MARGIN;
  const top = below + element.offsetHeight > window.innerHeight ? Math.max(MARGIN, rect.top - element.offsetHeight - MARGIN) : below;
  element.style.top = `${top}px`;
  element.style.left = `${Math.min(Math.max(MARGIN, rect.left), window.innerWidth - element.offsetWidth - MARGIN)}px`;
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
    placeNear(elements.saveNoteButton, selection.rect);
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
      const updated = await updateNote(note.id, { title });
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

  /** Draws the passage with its coloured underlines. */
  function fillBody(body, note) {
    body.replaceChildren(...splitByMarks(note.text, note.marks).map(({ text, color }) => {
      if (!color) return document.createTextNode(text);
      return node("span", `note-mark mark-${color}`, text);
    }));
  }

  /** The highlighted part of a passage as character offsets, trimmed of spaces; null if none. */
  function selectedRange(body) {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (!body.contains(range.commonAncestorContainer)) return null;
    const before = range.cloneRange();
    before.selectNodeContents(body);
    before.setEnd(range.startContainer, range.startOffset);
    const start = before.toString().length;
    const chosen = range.toString();
    const lead = chosen.length - chosen.trimStart().length;
    const end = start + chosen.trimEnd().length;
    return end > start + lead ? { start: start + lead, end } : null;
  }

  /** The note passage that holds the current highlight, with the highlighted range; null if none. */
  function highlightedNote() {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const container = selection.getRangeAt(0).commonAncestorContainer;
    const body = (container.nodeType === Node.ELEMENT_NODE ? container : container.parentElement)?.closest(".note-body");
    const note = body?.offsetParent && notes.find((item) => String(item.id) === body.dataset.noteId);
    const range = note && selectedRange(body);
    return range ? { note, body, range } : null;
  }

  /** Underlines the highlighted words in a colour, or clears underlines there when `color` is null. */
  async function markHighlighted(color) {
    const found = highlightedNote();
    if (!found) return;
    const { note, body, range } = found;
    try {
      note.marks = (await updateNote(note.id, { marks: applyMark(note.marks, range.start, range.end, color) })).marks;
      fillBody(body, note);
      window.getSelection().removeAllRanges();
    } catch (error) {
      console.error("Could not underline the note:", error);
      elements.notesStatus.textContent = "Could not save the underline. Try again.";
    }
  }

  /** The floating colour bar shown while words in a note are highlighted. */
  const markToolbar = node("div", "mark-toolbar hidden");
  const clearMarkButton = button("text-button", "Remove underline", () => markHighlighted(null));
  markToolbar.append(node("small", "", "Underline"));
  for (const color of MARK_COLORS) {
    const swatch = button(`mark-swatch mark-${color}`, "", () => markHighlighted(color));
    swatch.title = `Underline in ${color}`;
    markToolbar.append(swatch);
  }
  markToolbar.append(clearMarkButton);
  // Pressing the bar must not clear the highlight it is about to use.
  markToolbar.addEventListener("mousedown", (event) => event.preventDefault());
  document.body.append(markToolbar);

  /** Shows the colour bar by the highlighted words of a note (with "Remove" only where an underline is). */
  function updateMarkToolbar() {
    const found = highlightedNote();
    markToolbar.classList.toggle("hidden", !found);
    if (!found) return;
    const { note, range } = found;
    clearMarkButton.classList.toggle("hidden", !note.marks.some((mark) => mark.start < range.end && mark.end > range.start));
    placeNear(markToolbar, window.getSelection().getRangeAt(0).getBoundingClientRect());
  }

  /** One note: its name, when it was added and from which text, the passage, actions. */
  function noteRow(note) {
    const source = note.source ? ` · from “${note.source}”` : "";
    const body = node("p", "note-body");
    fillBody(body, note);
    body.lang = "he";
    body.dir = "rtl";
    body.dataset.noteId = note.id;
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
  const refreshFloatingButtons = () => {
    updateButton();
    updateMarkToolbar();
  };
  document.addEventListener("selectionchange", refreshFloatingButtons);
  elements.editableText.addEventListener("select", updateButton);
  elements.editableText.addEventListener("blur", updateButton);
  window.addEventListener("scroll", refreshFloatingButtons, { passive: true, capture: true });
  window.addEventListener("resize", refreshFloatingButtons);

  return { load };
}
