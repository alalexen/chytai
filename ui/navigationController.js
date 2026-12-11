/** Lightweight page navigation. Reading state remains mounted between views. */
const VIEWS = ["read", "saved", "texts", "calendar", "day", "study", "trainer", "progress", "notes"];

/** Switches page visibility without unmounting reading state. */
export function createNavigationController({ elements, onLeaveRead, onShow }) {
  let currentView = "read";

  /** Activates the requested page and updates navigation semantics. */
  function show(view) {
    if (!VIEWS.includes(view)) throw new Error("Unknown page: " + view);
    if (currentView === "read" && view !== "read") onLeaveRead();
    currentView = view;
    document.querySelectorAll("[data-page]").forEach((page) => {
      const active = page.dataset.page === view;
      page.classList.toggle("hidden", !active);
      page.setAttribute("aria-hidden", String(!active));
    });
    document.querySelectorAll("[data-nav]").forEach((button) => {
      const active = button.dataset.nav === (view === "day" ? "calendar" : view === "study" ? "saved" : view);
      button.classList.toggle("is-active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    document.title = (view === "read" ? "Hebrew Reader" : ({
      saved: "Saved Words", texts: "Saved Texts", calendar: "Word Calendar",
      day: "Words by Date", study: "Study Saved Words", trainer: "Trainer", progress: "Progress", notes: "Notes",
    })[view] + " · Hebrew Reader");
    window.scrollTo({ top: 0, behavior: "auto" });
    onShow(view);
  }

  elements.navRead.addEventListener("click", () => show("read"));
  elements.navSaved.addEventListener("click", () => show("saved"));
  elements.navTexts.addEventListener("click", () => show("texts"));
  elements.navCalendar.addEventListener("click", () => show("calendar"));
  elements.navNotes.addEventListener("click", () => show("notes"));
  elements.navTrainer.addEventListener("click", () => show("trainer"));
  elements.navProgress.addEventListener("click", () => show("progress"));
  return { show, current: () => currentView };
}
