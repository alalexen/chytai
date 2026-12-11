import { LANGUAGE_NAMES, MAX_TRANSLATION_LENGTH } from "../utils/languages.js";

/** Creates an element with an optional class and text content. */
export function node(tag, className = "", value = null) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== null) element.textContent = value;
  return element;
}

/** A text field for the translation of a word into one language. */
export function translationInput(code) {
  const input = node("input");
  input.type = "text";
  input.lang = code;
  input.maxLength = MAX_TRANSLATION_LENGTH;
  input.setAttribute("aria-label", `${LANGUAGE_NAMES[code]} translation`);
  return input;
}

/** Creates a plain (non-submit) button with a click handler. */
export function button(className, label, onClick) {
  const element = node("button", className, label);
  element.type = "button";
  element.addEventListener("click", onClick);
  return element;
}

/**
 * A name that can be changed in place: a heading with a Rename button that turns into
 * a text field (Enter or leaving saves, Escape cancels). `onRename(title)` gets the new name.
 */
export function renameableTitle(title, onRename) {
  const wrapper = node("div", "rename-title");
  const heading = node("h3", "rename-title-text", title);
  const trigger = button("text-button", "Rename", () => {
    const input = node("input", "rename-title-input");
    input.type = "text";
    input.maxLength = 240;
    input.value = heading.textContent;
    input.setAttribute("aria-label", "Name");
    let finished = false;
    const finish = (save) => {
      if (finished) return;
      finished = true;
      const next = input.value.trim();
      if (save && next && next !== heading.textContent) {
        heading.textContent = next;
        onRename(next);
      }
      input.replaceWith(heading);
      trigger.classList.remove("hidden");
      trigger.focus();
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") finish(true);
      if (event.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
    heading.replaceWith(input);
    trigger.classList.add("hidden");
    input.focus();
    input.select();
  });
  wrapper.append(heading, trigger);
  return wrapper;
}
