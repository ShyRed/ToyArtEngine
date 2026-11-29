/**
 * Glyph templates (M05 contract §9.3, §9.4): a Glyph description becomes a small tree of SVG node
 * specs once per (control, style, set and label versions) key, and every render builds the `<svg>`
 * from that cached tree with `createElementNS`, attributes and `textContent`. No markup string is
 * ever parsed, so neither Glyph Set data nor String Table labels can become markup (I10).
 *
 * Implementation note (§9.4): the contract's cache of parsed `<template>` elements became a cache of
 * node specs: the structural `UiDocument` has no `<template>`/`cloneNode`, and keycap labels come
 * from String Tables and the keyboard layout, which must never pass through `innerHTML`.
 *
 * @module
 */

import type { UiDocument, UiElement } from "../dom/ui_dom.ts";
import { GLYPH_PATH_DATA, type GlyphDescription } from "./glyph_set_format.ts";
import {
  faceDiamondShape,
  type GeneratedShape,
  keycapShape,
  numberedPadShape,
  type ShapeGlyph,
} from "./glyph_shapes.ts";
import type { GamepadGlyphStyle } from "./ui_glyphs.ts";

/** The SVG namespace. */
export const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/** One SVG element to create: tag, attributes, optional text and children. */
export interface GlyphNode {
  readonly tag: string;
  readonly attributes: readonly (readonly [string, string])[];
  readonly text?: string;
  readonly children?: readonly GlyphNode[];
}

/** A cache of Glyph node trees by key. */
export interface GlyphTemplateCache {
  /** The cached tree for `key`, built with `build` on first use. */
  get(key: string, build: () => GlyphNode): GlyphNode;
  /** Number of cached trees. */
  readonly size: number;
  /** Drops every tree (set, style or label change). */
  clear(): void;
}

/** A new, empty cache (one per runtime: no module-level state, I8). */
export function createGlyphTemplateCache(): GlyphTemplateCache {
  const templates = new Map<string, GlyphNode>();
  return {
    get(key, build) {
      let node = templates.get(key);
      if (node === undefined) {
        node = build();
        templates.set(key, node);
      }
      return node;
    },
    get size() {
      return templates.size;
    },
    clear: () => templates.clear(),
  };
}

const ROLE_ATTRIBUTES: Readonly<
  Record<ShapeGlyph["paths"][number]["role"], readonly (readonly [string, string])[]>
> = {
  bg: [
    ["fill", "var(--toy-glyph-bg, #fff)"],
    ["stroke", "currentColor"],
    ["stroke-width", "2"],
    ["stroke-linejoin", "round"],
  ],
  fg: [
    ["fill", "none"],
    ["stroke", "currentColor"],
    ["stroke-width", "2"],
    ["stroke-linecap", "round"],
    ["stroke-linejoin", "round"],
  ],
  accent: [
    ["fill", "var(--toy-glyph-accent, currentColor)"],
    ["stroke", "currentColor"],
    ["stroke-width", "1.5"],
    ["stroke-linejoin", "round"],
  ],
};

/** The drawable shape of a description in the given face-button style. */
function shapeOf(description: GlyphDescription, style: GamepadGlyphStyle): GeneratedShape {
  switch (description.kind) {
    case "key":
      return keycapShape(description.label);
    case "text":
      return keycapShape(description.label, true);
    case "face":
      return style === "numbered"
        ? numberedPadShape(description.position)
        : faceDiamondShape(description.position);
    case "shape":
      return description;
  }
}

/** The `<svg>` node tree of a description (paths that fail the path-data rule are skipped). */
export function glyphNodeOf(description: GlyphDescription, style: GamepadGlyphStyle): GlyphNode {
  const shape = shapeOf(description, style);
  const [minX, minY, width, height] = shape.viewBox;
  const children: GlyphNode[] = [];
  for (const entry of shape.paths) {
    if (!GLYPH_PATH_DATA.test(entry.d)) continue;
    children.push({
      tag: "path",
      attributes: [["d", entry.d], ["data-role", entry.role], ...ROLE_ATTRIBUTES[entry.role]],
    });
  }
  for (const text of shape.texts ?? []) {
    children.push({
      tag: "text",
      attributes: [
        ["x", String(text.x)],
        ["y", String(text.y)],
        ["text-anchor", "middle"],
        ["font-size", String(text.size)],
        ["font-weight", "700"],
        ["font-family", "system-ui, sans-serif"],
        ["fill", "currentColor"],
      ],
      text: text.label,
    });
  }
  return {
    tag: "svg",
    attributes: [
      ["viewBox", `${minX} ${minY} ${width} ${height}`],
      ["width", `${Math.round((width / height) * 1000) / 1000}em`],
      ["height", "1em"],
      ["aria-hidden", "true"],
      ["focusable", "false"],
      ["class", "toy-glyph__svg"],
    ],
    children,
  };
}

/** Builds the element tree of `node` in `document` (createElementNS only). */
export function instantiateGlyph(node: GlyphNode, document: UiDocument): UiElement {
  const element = document.createElementNS(SVG_NAMESPACE, node.tag);
  for (const [name, value] of node.attributes) element.setAttribute(name, value);
  if (node.text !== undefined) element.textContent = node.text;
  if (node.children !== undefined) {
    for (const child of node.children) element.append(instantiateGlyph(child, document));
  }
  return element;
}
