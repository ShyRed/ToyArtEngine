/**
 * Page visibility for the step-down monitor (M03 contract §8.7: active while the page is visible).
 *
 * @module
 */

/** Calls `onChange` with the page visibility (the step-down monitor pauses while hidden). */
export function watchVisibility(onChange: (visible: boolean) => void): () => void {
  if (typeof document === "undefined" || typeof document.addEventListener !== "function") {
    return () => {};
  }
  const listener = () => onChange(document.visibilityState !== "hidden");
  document.addEventListener("visibilitychange", listener);
  listener();
  return () => document.removeEventListener("visibilitychange", listener);
}
