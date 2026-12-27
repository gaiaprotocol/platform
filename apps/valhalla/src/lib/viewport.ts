/**
 * Keeps the app as tall as the part of the screen that the keyboard leaves free. Safari does not
 * make the page smaller for its keyboard: it lays it over the page and pushes the page up.
 */
export function followKeyboard() {
  const view = globalThis.visualViewport;
  if (!view) return;
  const root = document.documentElement;
  let tallest = 0;
  const fit = () => {
    // Someone has zoomed in, which is not about the keyboard.
    if (view.scale > 1.01) return;
    tallest = Math.max(tallest, view.height);
    root.style.setProperty("--height", `${view.height}px`);
    root.style.setProperty("--top", `${view.offsetTop}px`);
    root.toggleAttribute("data-keyboard", tallest - view.height > 140);
  };
  view.addEventListener("resize", fit);
  view.addEventListener("scroll", fit);
  addEventListener("orientationchange", () => (tallest = 0));
  fit();
}
