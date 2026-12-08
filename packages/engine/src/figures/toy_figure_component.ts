/**
 * Visual Component `toyFigure` (M21 contract §15.2, PROC-35): a procedural toy character, rendered
 * as a SkinnedMesh with the shared Toy Figure clip set. Defined in the engine because it ties
 * procgen (the Generator), animation (clips and graph) and render (the mesh) together.
 *
 * - Implementation note (Seed): a field schema cannot hold `null`, so `spec` is optional (absent
 *   = `randomToyFigureSpec(seed, archetype)`) and the part slots inside it are optional strings
 *   (absent = no part). {@link toyFigureSpecOf} turns a stored spec into a `ToyFigureSpec`.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";
import { TOY_FIGURE_GRAPH_ID } from "@toyart/animation";
import type { ToyFigureSpec } from "@toyart/procgen";

function proportion(doc: string) {
  return field.number({ default: 0.5, min: 0, max: 1, unit: "ratio", doc });
}

function part(doc: string) {
  return field.optional(field.string({ maxLength: 64, doc }));
}

function slot(defaultSlot: string, doc: string) {
  return field.string({ default: defaultSlot, maxLength: 64, doc });
}

/** A procedural toy character. */
export const ToyFigure = defineComponent("toyFigure", {
  doc: "A procedural toy character, rendered with the shared Toy Figure clip set (PROC-35).",
  visual: true,
  fields: {
    spec: field.optional(field.object({
      archetype: field.enum(["humanoid", "critter"], { doc: "Body plan." }),
      height: field.number({ default: 1, min: 0.4, max: 2, unit: "m", doc: "Figure height." }),
      headScale: proportion("Head size around the archetype default 0.5."),
      limbThickness: proportion("Limb thickness around 0.5."),
      bodyRoundness: proportion("Body roundness around 0.5."),
      legLength: proportion("Leg length around 0.5."),
      parts: field.object({
        hat: part("Hat from FIGURE_PARTS.hat; absent = none."),
        hair: part("Hair from FIGURE_PARTS.hair; absent = none."),
        tool: part("Tool from FIGURE_PARTS.tool; absent = none."),
        backpack: part("Backpack from FIGURE_PARTS.backpack; absent = none."),
      }, { doc: "Swappable parts by slot." }),
      colors: field.object({
        body: slot("hero-primary", "Body Palette Slot."),
        accent: slot("hero-accent", "Accent Palette Slot."),
        skin: slot("cream", "Skin Palette Slot."),
        face: slot("ink", "Face Palette Slot."),
      }, { doc: "Palette Slot ids." }),
      face: field.object({
        eyes: field.enum(["dot", "oval", "button"], { doc: "Eye shape." }),
        mouth: field.enum(["smile", "line", "open"], { doc: "Mouth set." }),
      }, { doc: "Face style." }),
      detail: field.integer({
        default: 2,
        min: 0,
        max: 3,
        doc: "0–3; the glue uses QualitySettings.figureDetail.",
      }),
    }, { doc: "The figure's spec; absent = filled from seed and archetype." })),
    archetype: field.enum(["humanoid", "critter"], { doc: "Body plan used when spec is absent." }),
    seed: field.integer({ default: 0, min: 0, doc: "Seed of the random spec and of variation." }),
    graph: field.assetId("animationGraph", {
      default: TOY_FIGURE_GRAPH_ID,
      dependency: false,
      doc: 'Animation Graph Asset ID; default the built-in "anim.toy-figure".',
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    toyFigure: ComponentData<typeof ToyFigure>;
  }
}

/** The stored spec of a `toyFigure` as a `ToyFigureSpec` (absent parts become null), or null. */
export function toyFigureSpecOf(
  figure: Readonly<ComponentData<typeof ToyFigure>>,
): ToyFigureSpec | null {
  const spec = figure.spec;
  if (spec === undefined) return null;
  return {
    ...spec,
    parts: {
      hat: spec.parts.hat ?? null,
      hair: spec.parts.hair ?? null,
      tool: spec.parts.tool ?? null,
      backpack: spec.parts.backpack ?? null,
    },
    colors: { ...spec.colors },
    face: { ...spec.face },
  };
}
