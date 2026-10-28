/** Light/dark switch, shared by the desktop rail and the More page. */
export function toggleTheme() {
  const el = document.documentElement;
  const next = el.dataset.theme === "light" ? "dark" : "light";
  el.dataset.theme = next;
  localStorage.setItem("theme", next);
  syncThemeColor();
}

/** Keep the browser/PWA chrome colour on the page background. */
export function syncThemeColor() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
}
