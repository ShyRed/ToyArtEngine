/**
 * Accessibility probes of the M18 e2e tests (M18 contract §13, §17): clipped text on the open
 * Screens (A11Y-03 reflow), WCAG contrast ratios from computed styles (A11Y-08) and the Overlay's
 * `--toy-text-scale`. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Page } from "playwright";

/**
 * Text elements of the modal slot (open Screens) whose content is cut off: wider or taller than
 * their box while their overflow hides it, or whose box sticks out of the viewport. Each entry is
 * `<tag>: "<text>" (<why>)`.
 */
export function clippedTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const slot = document.querySelector("[data-toy-slot='modal']");
    if (slot === null) return problems;
    const width = document.documentElement.clientWidth;
    for (const element of slot.querySelectorAll<HTMLElement>("*")) {
      const ownText = [...element.childNodes].some((node) =>
        node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== ""
      );
      if (!ownText) continue;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = element.getBoundingClientRect();
      const label = `${element.tagName.toLowerCase()}: "${
        element.textContent!.trim().slice(0, 40)
      }"`;
      const hidesX = style.overflowX === "hidden" || style.overflowX === "clip";
      const hidesY = style.overflowY === "hidden" || style.overflowY === "clip";
      if (hidesX && element.scrollWidth > element.clientWidth + 1) {
        problems.push(`${label} (cut off horizontally)`);
      } else if (hidesY && element.scrollHeight > element.clientHeight + 1) {
        problems.push(`${label} (cut off vertically)`);
      } else if (
        style.textOverflow === "ellipsis" && element.scrollWidth > element.clientWidth + 1
      ) {
        problems.push(`${label} (ellipsis)`);
      } else if (rect.right > width + 1 || rect.left < -1) {
        problems.push(`${label} (outside the viewport)`);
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
