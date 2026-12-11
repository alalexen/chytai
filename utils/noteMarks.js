/** Underline colours a note can use, in the order of the swatches. */
export const MARK_COLORS = ["red", "orange", "green", "blue", "purple"];

/**
 * Underlines characters [start, end) of a note in `color`; the new range replaces whatever it covers.
 * A null `color` only removes underlines there. Returns a new list sorted by position.
 */
export function applyMark(marks, start, end, color) {
  const kept = marks.flatMap((mark) => {
    if (mark.end <= start || mark.start >= end) return [mark];
    const pieces = [];
    if (mark.start < start) pieces.push({ ...mark, end: start });
    if (mark.end > end) pieces.push({ ...mark, start: end });
    return pieces;
  });
  if (color) kept.push({ start, end, color });
  return kept.sort((a, b) => a.start - b.start);
}

/** Cuts a text into runs, each with the colour of its underline or null: [{ text, color }]. */
export function splitByMarks(text, marks) {
  const runs = [];
  let position = 0;
  for (const mark of marks) {
    if (mark.start > position) runs.push({ text: text.slice(position, mark.start), color: null });
    runs.push({ text: text.slice(mark.start, mark.end), color: mark.color });
    position = mark.end;
  }
  if (position < text.length) runs.push({ text: text.slice(position), color: null });
  return runs;
}
