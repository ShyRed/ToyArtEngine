/**
 * Runs a callback once an element is on screen (`IntersectionObserver`), for work that only
 * matters while something is visible, such as rendering an Asset thumbnail.
 *
 * @module
 */

/**
 * Calls `onVisible` once `element` intersects the viewport (at once where `IntersectionObserver`
 * does not exist). Returns the cleanup, which stops watching.
 */
export function whenOnScreen(element: Element, onVisible: () => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    onVisible();
    return () => {};
  }
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    onVisible();
  });
  observer.observe(element);
  return () => observer.disconnect();
}
