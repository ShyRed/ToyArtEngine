/**
 * Declarative translation (M05 contract §10.5): every element under a root with
 * `data-toy-text`, `data-toy-label` or `data-toy-title` gets its text, `aria-label` or `title` from
 * the String Tables; `data-toy-args` supplies static arguments (TAE9508 when it is not a JSON
 * object of strings and numbers) and `data-toy-glyph-<arg>="<action>"` renders argument `<arg>` as
 * a `<toy-glyph action="<action>" label="control">` inside the text. Every target is written only
 * when its result changed. Text is inserted as text, never as markup (I10).
 *
 * @module
 */

import type { UiDocument, UiElement, UiNode } from "../dom/ui_dom.ts";
import type { MessageArgs } from "./message_format.ts";

/** What the scan needs from the localization part (one per runtime: no module state, I8). */
export interface LocalizeContext {
  /** The document `<toy-glyph>` elements are created in; null renders Glyph arguments as text. */
  readonly document: UiDocument | null;
  /** The formatted message of `key`. */
  t(key: string, args: MessageArgs | undefined): string;
  /** Argument names of the message `key` resolves to (empty when the key is missing). */
  argumentNames(key: string): readonly string[];
  /** The control label of an Action's Glyph on the Active Device (text fallback for Glyph args). */
  glyphLabel(action: string): string;
  /** Logs TAE9508 for `key` (the context logs once per element and attribute text). */
  invalidArguments(element: UiElement, key: string, text: string): void;
  /** The last rich text (with Glyphs) written per element, so unchanged text is not rebuilt. */
  readonly richText: WeakMap<object, string>;
}

/** The attributes the scan looks for. */
export const LOCALIZED_SELECTOR = "[data-toy-text], [data-toy-label], [data-toy-title]";

/** Private-use characters marking a Glyph argument inside a formatted message. */
const GLYPH_OPEN = "\uE000";
const GLYPH_CLOSE = "\uE001";
const GLYPH_MARK = /\uE000(\d+)\uE001/;

/** Translates the localized elements under `root` (root included). */
export function localizeTree(root: UiElement, context: LocalizeContext): void {
  if (isLocalized(root)) localizeElement(root, context);
  const elements = root.querySelectorAll(LOCALIZED_SELECTOR);
  for (let i = 0; i < elements.length; i++) localizeElement(elements[i], context);
}

function isLocalized(element: UiElement): boolean {
  return element.hasAttribute("data-toy-text") || element.hasAttribute("data-toy-label") ||
    element.hasAttribute("data-toy-title");
}

/** Translates one element's text, `aria-label` and `title` keys. */
export function localizeElement(element: UiElement, context: LocalizeContext): void {
  const textKey = element.getAttribute("data-toy-text");
  const labelKey = element.getAttribute("data-toy-label");
  const titleKey = element.getAttribute("data-toy-title");
  const args = staticArguments(element, textKey ?? labelKey ?? titleKey ?? "", context);
  if (textKey !== null) writeText(element, textKey, args, context);
  if (labelKey !== null) {
    writeAttribute(
      element,
      "aria-label",
      context.t(labelKey, withGlyphText(element, labelKey, args, context)),
    );
  }
  if (titleKey !== null) {
    writeAttribute(
      element,
      "title",
      context.t(titleKey, withGlyphText(element, titleKey, args, context)),
    );
  }
}

/** The `data-toy-args` object, or undefined (absent or invalid: TAE9508 through the context). */
function staticArguments(
  element: UiElement,
  key: string,
  context: LocalizeContext,
): MessageArgs | undefined {
  const text = element.getAttribute("data-toy-args");
  if (text === null) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  if (!isArgumentObject(parsed)) {
    context.invalidArguments(element, key, text);
    return undefined;
  }
  return parsed;
}

function isArgumentObject(value: unknown): value is Record<string, string | number> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((entry) =>
    typeof entry === "string" || typeof entry === "number"
  );
}

/** The Glyph argument of `name` on `element`: its Action, or null. */
function glyphAction(element: UiElement, name: string): string | null {
  const attribute = `data-toy-glyph-${name}`;
  return element.getAttribute(attribute) ?? element.getAttribute(attribute.toLowerCase());
}

/** `args` plus every Glyph argument as its control label text. */
function withGlyphText(
  element: UiElement,
  key: string,
  args: MessageArgs | undefined,
  context: LocalizeContext,
): MessageArgs | undefined {
  let result = args;
  for (const name of context.argumentNames(key)) {
    const action = glyphAction(element, name);
    if (action === null) continue;
    result = { ...result, [name]: context.glyphLabel(action) };
  }
  return result;
}

function writeAttribute(element: UiElement, name: string, value: string): void {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

/** Writes the text of `key`: plain text, or text with `<toy-glyph>` children for Glyph arguments. */
function writeText(
  element: UiElement,
  key: string,
  args: MessageArgs | undefined,
  context: LocalizeContext,
): void {
  const actions: string[] = [];
  const marked: Record<string, string | number | Date> = { ...args };
  if (context.document !== null) {
    for (const name of context.argumentNames(key)) {
      const action = glyphAction(element, name);
      if (action === null) continue;
      marked[name] = `${GLYPH_OPEN}${actions.length}${GLYPH_CLOSE}`;
      actions.push(action);
    }
  }
  if (actions.length === 0) {
    const text = context.t(key, withGlyphText(element, key, args, context));
    if (context.richText.delete(element) || element.textContent !== text) {
      element.textContent = text;
    }
    return;
  }
  const formatted = context.t(key, marked);
  const signature = `${formatted}\u0000${actions.join("\u0000")}`;
  if (context.richText.get(element) === signature) return;
  context.richText.set(element, signature);
  element.replaceChildren(...richNodes(formatted, actions, context.document!));
}

/** Splits the marked text into strings and `<toy-glyph label="control">` elements. */
function richNodes(
  formatted: string,
  actions: readonly string[],
  document: UiDocument,
): (UiNode | string)[] {
  const nodes: (UiNode | string)[] = [];
  let rest = formatted;
  for (;;) {
    const match = GLYPH_MARK.exec(rest);
    if (match === null) break;
    if (match.index > 0) nodes.push(rest.slice(0, match.index));
    const glyph = document.createElement("toy-glyph");
    glyph.setAttribute("action", actions[Number(match[1])]);
    glyph.setAttribute("label", "control");
    nodes.push(glyph);
    rest = rest.slice(match.index + match[0].length);
  }
  if (rest !== "") nodes.push(rest);
  return nodes;
}
