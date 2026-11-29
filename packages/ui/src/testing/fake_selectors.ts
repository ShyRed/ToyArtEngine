/**
 * A small CSS selector matcher for the fake DOM (tests only): comma lists, descendant (` `) and
 * child (`>`) combinators, and compounds of `tag`, `*`, `#id`, `.class`, `[attr]`, `[attr=value]`,
 * `[attr="value"]` and `:not(<compound>)`. Enough for focus group selectors and test queries.
 *
 * @module
 */

/** What the matcher reads from an element. */
export interface SelectorTarget {
  readonly tagName: string;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  readonly classList: { contains(token: string): boolean };
  readonly parentElement: SelectorTarget | null;
}

type Simple =
  | { readonly kind: "tag"; readonly name: string }
  | { readonly kind: "id"; readonly name: string }
  | { readonly kind: "class"; readonly name: string }
  | { readonly kind: "attr"; readonly name: string; readonly value: string | null }
  | { readonly kind: "not"; readonly inner: readonly Simple[] };

interface Step {
  readonly compound: readonly Simple[];
  /** How this step relates to the previous (left) one. */
  readonly combinator: " " | ">";
}

const cache = new Map<string, readonly (readonly Step[])[]>();

/** Splits `text` at `separator` outside brackets, parentheses and quotes. */
function splitTop(text: string, separator: (char: string) => boolean): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let current = "";
  for (const char of text) {
    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "[" || char === "(") depth++;
    else if (char === "]" || char === ")") depth--;
    else if (depth === 0 && separator(char)) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

function parseCompound(text: string): Simple[] {
  const simples: Simple[] = [];
  const pattern =
    /^(\*|[a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]|:not\(([^)]*)\)/g;
  let rest = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index !== rest) throw new Error(`fake DOM: unsupported selector "${text}"`);
    rest = match.index + match[0].length;
    if (match[1] !== undefined && match[1] !== "*") {
      simples.push({ kind: "tag", name: match[1].toUpperCase() });
    } else if (match[2] !== undefined) simples.push({ kind: "id", name: match[2] });
    else if (match[3] !== undefined) simples.push({ kind: "class", name: match[3] });
    else if (match[4] !== undefined) {
      simples.push({
        kind: "attr",
        name: match[4],
        value: match[5] ?? match[6] ?? match[7] ?? null,
      });
    } else if (match[8] !== undefined) {
      simples.push({ kind: "not", inner: parseCompound(match[8]) });
    }
  }
  if (rest !== text.length) throw new Error(`fake DOM: unsupported selector "${text}"`);
  return simples;
}

function parse(selector: string): readonly (readonly Step[])[] {
  const cached = cache.get(selector);
  if (cached !== undefined) return cached;
  const alternatives = splitTop(selector, (char) => char === ",").map((alternative) => {
    const tokens = splitTop(alternative.replace(/\s*>\s*/g, " > ").trim(), (c) => /\s/.test(c))
      .filter((token) => token !== "");
    const steps: Step[] = [];
    let combinator: " " | ">" = " ";
    for (const token of tokens) {
      if (token === ">") {
        combinator = ">";
        continue;
      }
      steps.push({ compound: parseCompound(token), combinator });
      combinator = " ";
    }
    return steps;
  });
  cache.set(selector, alternatives);
  return alternatives;
}

function matchesCompound(element: SelectorTarget, compound: readonly Simple[]): boolean {
  for (const simple of compound) {
    switch (simple.kind) {
      case "tag":
        if (element.tagName.toUpperCase() !== simple.name) return false;
        break;
      case "id":
        if (element.getAttribute("id") !== simple.name) return false;
        break;
      case "class":
        if (!element.classList.contains(simple.name)) return false;
        break;
      case "attr":
        if (!element.hasAttribute(simple.name)) return false;
        if (simple.value !== null && element.getAttribute(simple.name) !== simple.value) {
          return false;
        }
        break;
      case "not":
        if (matchesCompound(element, simple.inner)) return false;
        break;
    }
  }
  return true;
}

function matchesSteps(element: SelectorTarget, steps: readonly Step[], index: number): boolean {
  if (!matchesCompound(element, steps[index].compound)) return false;
  if (index === 0) return true;
  const combinator = steps[index].combinator;
  let ancestor = element.parentElement;
  while (ancestor !== null) {
    if (matchesSteps(ancestor, steps, index - 1)) return true;
    if (combinator === ">") return false;
    ancestor = ancestor.parentElement;
  }
  return false;
}

/** True when `element` matches `selector` (see the module doc for the supported syntax). */
export function matchesSelector(element: SelectorTarget, selector: string): boolean {
  return parse(selector).some((steps) => matchesSteps(element, steps, steps.length - 1));
}
