/**
 * The UI overflow probe (QA-23, M22 contract §19.3, TAE9731): runs in every `ui-*` visual case
 * before the capture and fails the case, naming the element, when inside the Overlay a visible
 * element
 *
 * - (a) clips its content: `scrollWidth > clientWidth + 1` or `scrollHeight > clientHeight + 1`
 *   while that axis's overflow is `hidden` or `clip`, or
 * - (b) is content (it holds text or is a control) whose box leaves the viewport minus the
 *   safe-area insets (`--toy-safe-*`, measured in the Overlay).
 *
 * Scrollable regions (`overflow: auto | scroll`) are allowed: their descendants may extend past the
 * viewport (they scroll into view). The `world` layer (anchored labels follow 3D points) is left
 * out, and so is a single-line text deliberately cut with `text-overflow: ellipsis` (editor rows
 * and tabs show long names that way). So is a box of at most 1×1 px: the visually hidden pattern
 * (`.toy-visually-hidden`, live regions and the dialogue's full line for screen readers) clips its
 * text on purpose and shows nothing. The page gathers plain facts ({@link gatherOverflowFacts}); the
 * decision ({@link overflowFindings}) is pure, so it is unit-tested headless.
 *
 * Not a test file.
 *
 * @module
 */

import type { Page } from "playwright";
import { toolchainErrors } from "../../../tools/toolchain/toolchain_errors.ts";
import type { VisualProbeReport } from "../../../tools/visual/visual_report.ts";

/** A box in CSS px. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** What the probe reads of one visible element in the page. */
export interface ElementFacts {
  /** A readable CSS selector (tag, id, classes and `data-toy-*` of the element and two ancestors). */
  readonly selector: string;
  readonly overflowX: string;
  readonly overflowY: string;
  readonly textOverflow: string;
  readonly scrollWidth: number;
  readonly clientWidth: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly box: Box;
  /** Holds a non-blank text node of its own, or is a control (button, input, link, tab stop). */
  readonly content: boolean;
  /** Has an ancestor inside the Overlay whose overflow scrolls (`auto` or `scroll`). */
  readonly inScroller: boolean;
}

/** The page's facts: viewport, safe-area insets and every visible Overlay element. */
export interface OverflowFacts {
  readonly viewport: { readonly width: number; readonly height: number };
  readonly insets: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly elements: readonly ElementFacts[];
}

/** One element the probe fails. */
export interface OverflowFinding {
  readonly selector: string;
  readonly kind: "clipped" | "outside";
  /** The sizes that failed, for the TAE9731 message. */
  readonly sizes: string;
}

/** Tolerance of every comparison, px (sub-pixel layout rounding). */
export const OVERFLOW_SLACK_PX = 1;

/** The largest box, px, the visually hidden pattern draws (it shows nothing). */
export const VISUALLY_HIDDEN_MAX_PX = 1;

const CLIPPING = new Set(["hidden", "clip"]);

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/** The findings of §19.3 (a) and (b) over the gathered facts (see the module doc). */
export function overflowFindings(facts: OverflowFacts): OverflowFinding[] {
  const findings: OverflowFinding[] = [];
  const safe: Box = {
    left: facts.insets.left,
    top: facts.insets.top,
    right: facts.viewport.width - facts.insets.right,
    bottom: facts.viewport.height - facts.insets.bottom,
  };
  for (const element of facts.elements) {
    const box = element.box;
    if (
      box.right - box.left <= VISUALLY_HIDDEN_MAX_PX &&
      box.bottom - box.top <= VISUALLY_HIDDEN_MAX_PX
    ) continue;
    const clipsX = CLIPPING.has(element.overflowX) && element.textOverflow !== "ellipsis" &&
      element.scrollWidth > element.clientWidth + OVERFLOW_SLACK_PX;
    const clipsY = CLIPPING.has(element.overflowY) &&
      element.scrollHeight > element.clientHeight + OVERFLOW_SLACK_PX;
    if (clipsX || clipsY) {
      findings.push({
        selector: element.selector,
        kind: "clipped",
        sizes: `scroll ${element.scrollWidth}×${element.scrollHeight} in client ` +
          `${element.clientWidth}×${element.clientHeight}, overflow ${element.overflowX}/${element.overflowY}`,
      });
      continue;
    }
    if (!element.content || element.inScroller) continue;
    const outside = box.left < safe.left - OVERFLOW_SLACK_PX ||
      box.top < safe.top - OVERFLOW_SLACK_PX ||
      box.right > safe.right + OVERFLOW_SLACK_PX ||
      box.bottom > safe.bottom + OVERFLOW_SLACK_PX;
    if (outside) {
      findings.push({
        selector: element.selector,
        kind: "outside",
        sizes:
          `box ${round(box.left)},${round(box.top)}–${round(box.right)},${round(box.bottom)} ` +
          `outside the safe viewport ${safe.left},${safe.top}–${safe.right},${safe.bottom}`,
      });
    }
  }
  return findings;
}

/**
 * The probe as a visual probe report (`uiOverflow`): passing without findings, else failing with
 * the TAE9731 message of the first finding and the selectors of the others.
 */
export function overflowProbeReport(
  testCase: string,
  findings: readonly OverflowFinding[],
): VisualProbeReport {
  if (findings.length === 0) {
    return {
      name: "uiOverflow",
      pass: true,
      value: 0,
      detail: "no element clips or leaves the safe viewport",
    };
  }
  const [first, ...rest] = findings;
  const message = toolchainErrors.uiOverflow({
    testCase,
    selector: first.selector,
    sizes: first.sizes,
  }).message.split("\n")[0];
  const more = rest.length === 0
    ? ""
    : `; also ${
      rest.slice(0, 5).map((finding) => `${finding.selector} (${finding.kind})`).join(", ")
    }${rest.length > 5 ? ` and ${rest.length - 5} more` : ""}`;
  return { name: "uiOverflow", pass: false, value: findings.length, detail: `${message}${more}` };
}

/** Reads the facts of every visible element inside the page's Overlay (browser code). */
export function gatherOverflowFacts(page: Page): Promise<OverflowFacts> {
  return page.evaluate(() => {
    const overlay = document.querySelector<HTMLElement>("[data-toyart-overlay]");
    const viewport = { width: innerWidth, height: innerHeight };
    if (overlay === null) {
      return { viewport, insets: { top: 0, right: 0, bottom: 0, left: 0 }, elements: [] };
    }
    // The safe-area insets as the Overlay resolves them (env() or an injected override).
    const meter = document.createElement("div");
    meter.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;" +
      "padding:var(--toy-safe-top) var(--toy-safe-right) var(--toy-safe-bottom) var(--toy-safe-left)";
    overlay.append(meter);
    const metered = getComputedStyle(meter);
    const insets = {
      top: parseFloat(metered.paddingTop) || 0,
      right: parseFloat(metered.paddingRight) || 0,
      bottom: parseFloat(metered.paddingBottom) || 0,
      left: parseFloat(metered.paddingLeft) || 0,
    };
    meter.remove();
    const describe = (element: Element): string => {
      const part = (node: Element) => {
        const id = node.id === "" ? "" : `#${node.id}`;
        const classes = [...node.classList].slice(0, 3).map((name) => `.${name}`).join("");
        const data = [...node.attributes]
          .filter((attribute) => attribute.name.startsWith("data-toy"))
          .slice(0, 2)
          .map((attribute) =>
            `[${attribute.name}${attribute.value === "" ? "" : `="${attribute.value}"`}]`
          )
          .join("");
        return `${node.tagName.toLowerCase()}${id}${classes}${data}`;
      };
      const parts = [part(element)];
      let parent = element.parentElement;
      while (parent !== null && parent !== overlay && parts.length < 3) {
        parts.unshift(part(parent));
        parent = parent.parentElement;
      }
      return parts.join(" > ");
    };
    const CONTROL = /^(BUTTON|INPUT|SELECT|TEXTAREA)$/;
    const elements = [];
    for (const element of overlay.querySelectorAll<HTMLElement>("*")) {
      if (element.closest('[data-toy-layer="world"]') !== null) continue;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const ownText = [...element.childNodes].some((node) =>
        node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== ""
      );
      const control = CONTROL.test(element.tagName) ||
        (element.tagName === "A" && element.hasAttribute("href")) ||
        element.getAttribute("tabindex") === "0";
      let inScroller = false;
      for (
        let parent = element.parentElement;
        parent !== null && parent !== overlay;
        parent = parent.parentElement
      ) {
        const parentStyle = getComputedStyle(parent);
        if (/(auto|scroll)/.test(`${parentStyle.overflowX} ${parentStyle.overflowY}`)) {
          inScroller = true;
          break;
        }
      }
      elements.push({
        selector: describe(element),
        overflowX: style.overflowX,
        overflowY: style.overflowY,
        textOverflow: style.textOverflow,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
        box: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
        content: ownText || control,
        inScroller,
      });
    }
    return { viewport, insets, elements };
  });
}

/** Gathers the facts and returns the probe report of `testCase` (§19.3). */
export async function runOverflowProbe(page: Page, testCase: string): Promise<VisualProbeReport> {
  return overflowProbeReport(testCase, overflowFindings(await gatherOverflowFacts(page)));
}
