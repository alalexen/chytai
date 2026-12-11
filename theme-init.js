// Apply the stored appearance before CSS paints to avoid flashing the wrong theme.
try {
  const saved = JSON.parse(localStorage.getItem("hebrewReaderSettings") || "{}");
  document.documentElement.dataset.theme = saved.theme === "dark" ? "dark" : "light";
} catch {
  document.documentElement.dataset.theme = "light";
}
