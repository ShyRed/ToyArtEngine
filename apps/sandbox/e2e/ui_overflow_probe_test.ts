/**
 * The UI overflow probe's decision (QA-23, M22 contract §19.3): clipped text under `hidden` or
 * `clip` fails, scrolling regions and ellipsis rows pass, content outside the safe viewport fails
 * (insets included), content inside a scroller passes, and a failure reads as TAE9731.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  type ElementFacts,
  type OverflowFacts,
  overflowFindings,
  overflowProbeReport,
} from "./ui_overflow_probe.ts";

/** A visible 100 × 20 content element at 10,10 that fits. */
function element(overrides: Partial<ElementFacts> = {}): ElementFacts {
  return {
    selector: "p.toy-text",
    overflowX: "visible",
    overflowY: "visible",
    textOverflow: "clip",
    scrollWidth: 100,
    clientWidth: 100,
    scrollHeight: 20,
    clientHeight: 20,
    box: { left: 10, top: 10, right: 110, bottom: 30 },
    content: true,
    inScroller: false,
    ...overrides,
  };
}

function facts(
  elements: ElementFacts[],
  insets = { top: 0, right: 0, bottom: 0, left: 0 },
): OverflowFacts {
  return { viewport: { width: 400, height: 300 }, insets, elements };
}

Deno.test("clipped content under hidden or clip fails; scrolling, ellipsis and fitting pass", () => {
  const findings = overflowFindings(facts([
    element({ selector: "a", overflowX: "hidden", scrollWidth: 140 }),
    element({ selector: "b", overflowY: "clip", scrollHeight: 40 }),
    element({ selector: "c", overflowX: "auto", scrollWidth: 400 }),
    element({ selector: "d", overflowX: "hidden", textOverflow: "ellipsis", scrollWidth: 400 }),
    element({ selector: "e", overflowX: "hidden", scrollWidth: 101 }),
    element({ selector: "f" }),
  ]));
  assertEquals(findings.map((finding) => [finding.selector, finding.kind]), [
    ["a", "clipped"],
    ["b", "clipped"],
  ]);
  assert(findings[0].sizes.includes("scroll 140×20 in client 100×20"), findings[0].sizes);
});

Deno.test("a visually hidden 1 × 1 box clips its text on purpose and passes", () => {
  const hidden = { left: 0, top: 0, right: 1, bottom: 1 };
  const findings = overflowFindings(facts([
    element({
      selector: "div.toy-visually-hidden[data-toy-announce]",
      overflowX: "hidden",
      overflowY: "hidden",
      scrollWidth: 107,
      clientWidth: 1,
      scrollHeight: 22,
      clientHeight: 1,
      box: hidden,
    }),
    element({ selector: "wide", overflowX: "hidden", scrollWidth: 140 }),
  ]));
  assertEquals(findings.map((finding) => finding.selector), ["wide"]);
});

Deno.test("content outside the viewport minus the safe-area insets fails", () => {
  const insets = { top: 47, right: 0, bottom: 34, left: 0 };
  const findings = overflowFindings(facts([
    element({ selector: "top", box: { left: 10, top: 20, right: 110, bottom: 40 } }),
    element({ selector: "inside", box: { left: 10, top: 50, right: 110, bottom: 70 } }),
    element({ selector: "bottom", box: { left: 10, top: 250, right: 110, bottom: 280 } }),
    element({ selector: "right", box: { left: 350, top: 100, right: 410, bottom: 120 } }),
    element({
      selector: "scrolled",
      box: { left: 10, top: 500, right: 110, bottom: 520 },
      inScroller: true,
    }),
    element({
      selector: "backdrop",
      box: { left: 0, top: 0, right: 400, bottom: 300 },
      content: false,
    }),
  ], insets));
  assertEquals(findings.map((finding) => finding.selector), ["top", "bottom", "right"]);
  assert(findings.every((finding) => finding.kind === "outside"));
});

Deno.test("the probe report: passing without findings, TAE9731 naming the first one otherwise", () => {
  assertEquals(overflowProbeReport("ui-hud-200", []).pass, true);
  const report = overflowProbeReport("ui-hud-200", [
    { selector: "div.toy-counter", kind: "clipped", sizes: "scroll 140×20 in client 100×20" },
    { selector: "div.toy-timer", kind: "outside", sizes: "box" },
  ]);
  assertEquals([report.name, report.pass, report.value], ["uiOverflow", false, 2]);
  assert(report.detail.startsWith("TAE9731"), report.detail);
  assert(
    report.detail.includes("ui-hud-200") && report.detail.includes("div.toy-counter"),
    report.detail,
  );
  assert(report.detail.includes("also div.toy-timer (outside)"), report.detail);
});
