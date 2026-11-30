/**
 * The style panel's logic (M08 §15.1): blend weights, Style settings, compare captures that always
 * restore the style, and the Style Preset document.
 *
 * @module
 */

import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import { resolveStyleSpec, type StyleSpec } from "@toyart/style";
import { createMemoryDocuments } from "../save/memory_documents.ts";
import {
  blendOf,
  compareStyles,
  overridesOf,
  saveStylePreset,
  sliderPresetIds,
  stylePresetDocument,
  styleSpecOf,
  withWeight,
} from "./style_model.ts";

Deno.test("weights come from every Style setting form", () => {
  assertEquals(blendOf(undefined), { diorama: 1 });
  assertEquals(blendOf("storybook"), { storybook: 1 });
  assertEquals(blendOf({ blend: { diorama: 0.3, storybook: 0.7 } }), {
    diorama: 0.3,
    storybook: 0.7,
  });
  assertEquals(overridesOf({ blend: { diorama: 1 }, overrides: { palette: "pastel" } as never }), [
    { palette: "pastel" },
  ] as never);
  assertEquals(sliderPresetIds({ custom: 1 }), ["diorama", "storybook", "custom"]);
});

Deno.test("slider changes normalise the blend; all-zero is refused", () => {
  const weights = withWeight(withWeight({ diorama: 1 }, "storybook", 3), "diorama", 1);
  assertEquals(weights, { diorama: 1, storybook: 1 });
  assertEquals(styleSpecOf(weights), { blend: { diorama: 0.5, storybook: 0.5 } });
  assertEquals(styleSpecOf({ diorama: 0 }), null);
});

Deno.test("compare captures each preset and the blend, then restores the style", async () => {
  const set: StyleSpec[] = [];
  let calls = 0;
  const captures = await compareStyles({
    style: { set: (spec) => void set.push(spec) },
    capture: () => Promise.resolve(new Blob([String(calls++)])),
    presetIds: ["diorama", "storybook"],
    blend: { blend: { diorama: 0.5, storybook: 0.5 } },
    current: "storybook",
  });
  assertEquals(captures.map((capture) => capture.label), ["diorama", "storybook", "blend"]);
  assertEquals(set.at(-1), "storybook");
  const failing: StyleSpec[] = [];
  await assertRejects(() =>
    compareStyles({
      style: { set: (spec) => void failing.push(spec) },
      capture: () => Promise.reject(new Error("no GPU")),
      presetIds: ["diorama"],
      blend: "diorama",
      current: "storybook",
    })
  );
  assertEquals(failing.at(-1), "storybook", "restored after a failed capture");
});

Deno.test("Save as Style Preset writes data.style-<name> with the preset renamed", async () => {
  const preset = resolveStyleSpec({ blend: { diorama: 0.5, storybook: 0.5 } });
  const document = stylePresetDocument("warm-yard", preset);
  assertEquals([document.type, document.id, document.preset.id], [
    "stylePreset",
    "data.style-warm-yard",
    "warm-yard",
  ]);
  assertThrows(() => stylePresetDocument("Warm Yard", preset), RangeError);
  const documents = createMemoryDocuments();
  assertEquals((await saveStylePreset(documents, document, null)).ok, true);
  assertEquals((await saveStylePreset(documents, document, null)).ok, false);
});
