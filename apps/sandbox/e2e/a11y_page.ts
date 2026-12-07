/**
 * Accessibility probes of the M18 e2e tests (M18 contract §13, §17): clipped text on the open
 * Screens (A11Y-03 reflow), WCAG contrast ratios from computed styles (A11Y-08) and the Overlay's
 * `--toy-text-scale`. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Page } from "playwright";

/**
 * Text elements of every Overlay slot (open Screens, toasts, HUD widgets) whose content is cut off
 * (M18 §13.3): wider or taller than their box while their overflow hides it, ellipsized, cut by an
 * ancestor that hides its overflow, outside their nearest `.toy-panel`, or outside the viewport.
 * Panels and ancestors that scroll an axis are not checked on that axis (scrolling is reflow).
 * Visually hidden live regions are skipped. Each entry is `<slot> <tag>: "<text>" (<why>)`.
 */
export function clippedTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const width = document.documentElement.clientWidth;
    const hides = (value: string) => value === "hidden" || value === "clip";
    const scrolls = (value: string) => value === "auto" || value === "scroll";
    /** Whether `inner` sticks out of `outer` on an axis, by more than a pixel. */
    const outsideX = (inner: DOMRect, outer: DOMRect) =>
      inner.left < outer.left - 1 || inner.right > outer.right + 1;
    const outsideY = (inner: DOMRect, outer: DOMRect) =>
      inner.top < outer.top - 1 || inner.bottom > outer.bottom + 1;
    const slots = document.querySelectorAll<HTMLElement>("[data-toyart-overlay] [data-toy-slot]");
    for (const slot of slots) {
      const slotName = slot.getAttribute("data-toy-slot");
      for (const element of slot.querySelectorAll<HTMLElement>("*")) {
        const ownText = [...element.childNodes].some((node) =>
          node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== ""
        );
        if (!ownText || element.closest(".toy-visually-hidden") !== null) continue;
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const box = element.getBoundingClientRect();
        if (box.width === 0 && box.height === 0) continue;
        const range = document.createRange();
        range.selectNodeContents(element);
        const text = range.getBoundingClientRect();
        const label = `${slotName} ${element.tagName.toLowerCase()}: "${
          element.textContent!.trim().slice(0, 40)
        }"`;
        if (hides(style.overflowX) && element.scrollWidth > element.clientWidth + 1) {
          problems.push(`${label} (cut off horizontally)`);
          continue;
        }
        if (hides(style.overflowY) && element.scrollHeight > element.clientHeight + 1) {
          problems.push(`${label} (cut off vertically)`);
          continue;
        }
        if (style.textOverflow === "ellipsis" && element.scrollWidth > element.clientWidth + 1) {
          problems.push(`${label} (ellipsis)`);
          continue;
        }
        if (text.right > width + 1 || text.left < -1) {
          problems.push(`${label} (outside the viewport)`);
          continue;
        }
        // An ancestor that hides its overflow cuts the text, unless a scroller below it holds the
        // text on that axis (then the text is reachable by scrolling).
        let cutBy: string | null = null;
        let scrolledX = false;
        let scrolledY = false;
        for (let at = element.parentElement; at !== null && cutBy === null; at = at.parentElement) {
          const atStyle = getComputedStyle(at);
          const atRect = at.getBoundingClientRect();
          if (
            (!scrolledX && hides(atStyle.overflowX) && outsideX(text, atRect)) ||
            (!scrolledY && hides(atStyle.overflowY) && outsideY(text, atRect))
          ) {
            cutBy = `${at.tagName.toLowerCase()}.${at.className}`;
          }
          scrolledX ||= scrolls(atStyle.overflowX);
          scrolledY ||= scrolls(atStyle.overflowY);
          if (at === slot) break;
        }
        if (cutBy !== null) {
          problems.push(`${label} (cut off by ${cutBy})`);
          continue;
        }
        const panel = element.parentElement?.closest<HTMLElement>(".toy-panel") ?? null;
        if (panel !== null && slot.contains(panel)) {
          // A scroller between the text and its panel (or the panel itself) may move the text out
          // of view on that axis: reachable by scrolling, so not clipped.
          let scrollX = false;
          let scrollY = false;
          for (let at = element.parentElement; at !== null; at = at.parentElement) {
            const atStyle = getComputedStyle(at);
            scrollX ||= scrolls(atStyle.overflowX);
            scrollY ||= scrolls(atStyle.overflowY);
            if (at === panel) break;
          }
          const panelRect = panel.getBoundingClientRect();
          if (
            (!scrollX && outsideX(text, panelRect)) || (!scrollY && outsideY(text, panelRect))
          ) {
            problems.push(`${label} (outside its panel)`);
          }
        }
      }
    }
    return problems;
  });
}

/** The Overlay root's computed `--toy-text-scale` as a number (NaN when unset). */
export async function textScaleVariable(page: Page): Promise<number> {
  const value = await page.evaluate(() =>
    getComputedStyle(document.querySelector<HTMLElement>("[data-toyart-overlay]")!)
      .getPropertyValue("--toy-text-scale").trim()
  );
  return Number(value === "" ? NaN : value);
}

/** sRGB channel (0..255) to linear light. */
function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of an `rgb(r, g, b)` / `rgba(...)` colour. */
export function relativeLuminance(color: string): number {
  const [r, g, b] = (color.match(/[\d.]+/g) ?? ["0", "0", "0"]).map(Number);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio of two computed colours. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * For each text element of the open Screens: its colour and the background colour of the nearest
 * ancestor with an opaque background (computed styles).
 */
export function textColourPairs(
  page: Page,
): Promise<{ text: string; color: string; background: string }[]> {
  return page.evaluate(() => {
    const opaque = (color: string) => {
      const alpha = color.startsWith("rgba") ? Number(color.split(",")[3]?.replace(")", "")) : 1;
      return color !== "transparent" && alpha >= 0.99;
    };
    const pairs: { text: string; color: string; background: string }[] = [];
    const slot = document.querySelector("[data-toy-slot='modal']");
    if (slot === null) return pairs;
    for (const element of slot.querySelectorAll<HTMLElement>("*")) {
      const ownText = [...element.childNodes].some((node) =>
        node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== ""
      );
      if (!ownText || element.getBoundingClientRect().width === 0) continue;
      let background = "rgb(0, 0, 0)";
      for (let at: HTMLElement | null = element; at !== null; at = at.parentElement) {
        const color = getComputedStyle(at).backgroundColor;
        if (opaque(color)) {
          background = color;
          break;
        }
      }
      pairs.push({
        text: element.textContent!.trim().slice(0, 40),
        color: getComputedStyle(element).color,
        background,
      });
    }
    return pairs;
  });
}
