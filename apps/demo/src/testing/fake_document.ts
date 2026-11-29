/**
 * A small fake document for the demo's headless UI tests. Passing it as
 * `createGame({ headless: true, ui: { document } })` makes the engine build the whole Overlay on it,
 * so Screens, focus groups, the Choice Stepper and localized text behave as on the page while the
 * tests run under `deno test` (no browser, no DOM library).
 *
 * It implements the structural `UiDocument` / `UiElement` types of `@toyart/engine` and nothing
 * else: no layout, no CSS, no custom elements (`<toy-glyph>` stays a plain element). Selectors:
 * comma lists, the descendant combinator, and compounds of `tag`, `#id`, `.class`, `[attr]`,
 * `[attr=value]` (quoted or not) and `:not(<compound>)`.
 *
 * A Game Developer can copy this file for their own headless UI tests.
 *
 * @module
 */

import type { UiDocument, UiElement, UiNode, UiText } from "@toyart/engine";

type Listener = (event: Event) => void;
type Child = FakeElement | FakeText;

/** Tags focusable without a tabindex attribute. */
const FOCUSABLE = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA", "A"]);

/** A Text node. */
export class FakeText implements UiText {
  parent: FakeElement | null = null;
  constructor(readonly ownerDocument: FakeDocument, public data: string) {}
  get parentElement(): FakeElement | null {
    return this.parent;
  }
  get isConnected(): boolean {
    return this.parent?.isConnected ?? false;
  }
  remove(): void {
    this.parent?.removeChild(this);
  }
}

/** An element: attributes, classes, style, children, focus and bubbling events. */
export class FakeElement implements UiElement {
  parent: FakeElement | null = null;
  inert = false;
  readonly tagName: string;
  readonly childNodes: Child[] = [];
  readonly #attributes = new Map<string, string>();
  readonly #listeners = new Map<string, Set<Listener>>();
  readonly #style = new Map<string, string>();

  constructor(
    readonly ownerDocument: FakeDocument,
    tagName: string,
    readonly namespaceURI: string | null = null,
  ) {
    this.tagName = namespaceURI === null ? tagName.toUpperCase() : tagName;
  }

  get parentElement(): FakeElement | null {
    return this.parent;
  }
  get isConnected(): boolean {
    return this === this.ownerDocument.body || (this.parent?.isConnected ?? false);
  }
  get children(): FakeElement[] {
    return this.childNodes.filter((child): child is FakeElement => child instanceof FakeElement);
  }
  get firstChild(): Child | null {
    return this.childNodes[0] ?? null;
  }

  // Attributes, id, classes, style, tab order.
  getAttribute(name: string): string | null {
    return this.#attributes.get(name) ?? null;
  }
  hasAttribute(name: string): boolean {
    return this.#attributes.has(name);
  }
  setAttribute(name: string, value: string): void {
    this.#attributes.set(name, String(value));
  }
  removeAttribute(name: string): void {
    this.#attributes.delete(name);
  }
  toggleAttribute(name: string, force?: boolean): boolean {
    const on = force ?? !this.hasAttribute(name);
    if (on && !this.hasAttribute(name)) this.setAttribute(name, "");
    if (!on) this.removeAttribute(name);
    return on;
  }
  get id(): string {
    return this.getAttribute("id") ?? "";
  }
  set id(value: string) {
    this.setAttribute("id", value);
  }
  get tabIndex(): number {
    const value = this.getAttribute("tabindex");
    if (value !== null) return Number.parseInt(value, 10);
    return FOCUSABLE.has(this.tagName) ? 0 : -1;
  }
  set tabIndex(value: number) {
    this.setAttribute("tabindex", String(value));
  }
  readonly classList = {
    add: (...tokens: string[]): void => this.#setClasses([...this.#classes(), ...tokens]),
    remove: (...tokens: string[]): void =>
      this.#setClasses(this.#classes().filter((token) => !tokens.includes(token))),
    contains: (token: string): boolean => this.#classes().includes(token),
    toggle: (token: string, force?: boolean): boolean => {
      const on = force ?? !this.classList.contains(token);
      if (on) this.classList.add(token);
      else this.classList.remove(token);
      return on;
    },
  };
  readonly style = {
    setProperty: (name: string, value: string | null): void => {
      if (value === null || value === "") this.#style.delete(name);
      else this.#style.set(name, value);
    },
    removeProperty: (name: string): string => {
      const old = this.#style.get(name) ?? "";
      this.#style.delete(name);
      return old;
    },
    getPropertyValue: (name: string): string => this.#style.get(name) ?? "",
  };

  // Children and text.
  get textContent(): string {
    return this.childNodes.map((child) =>
      child instanceof FakeText ? child.data : child.textContent
    ).join("");
  }
  set textContent(value: string | null) {
    this.replaceChildren(...(value === null || value === "" ? [] : [value]));
  }
  append(...nodes: (UiNode | string)[]): void {
    for (const node of nodes) this.insertBefore(this.#child(node), null);
  }
  prepend(...nodes: (UiNode | string)[]): void {
    const first = this.firstChild;
    for (const node of nodes) this.insertBefore(this.#child(node), first);
  }
  insertBefore(node: UiNode, before: UiNode | null): UiNode {
    const child = node as Child;
    child.parent?.removeChild(child);
    const index = before === null ? -1 : this.childNodes.indexOf(before as Child);
    if (index < 0) this.childNodes.push(child);
    else this.childNodes.splice(index, 0, child);
    child.parent = this;
    return node;
  }
  replaceChildren(...nodes: (UiNode | string)[]): void {
    for (const child of [...this.childNodes]) this.removeChild(child);
    this.append(...nodes);
  }
  removeChild(child: Child): void {
    const index = this.childNodes.indexOf(child);
    if (index < 0) return;
    this.childNodes.splice(index, 1);
    child.parent = null;
    const document = this.ownerDocument;
    if (child instanceof FakeElement && child.contains(document.activeElement)) {
      document.activeElement = document.body;
    }
  }
  remove(): void {
    this.parent?.removeChild(this);
  }
  contains(other: UiNode | null): boolean {
    for (let node = other as Child | null; node !== null; node = node.parent) {
      if (node === this) return true;
    }
    return false;
  }

  // Queries.
  matches(selector: string): boolean {
    return matchesSelector(this, selector);
  }
  closest(selector: string): FakeElement | null {
    if (this.matches(selector)) return this;
    let element = this.parent;
    while (element !== null && !element.matches(selector)) element = element.parent;
    return element;
  }
  querySelectorAll(selector: string): FakeElement[] {
    const found: FakeElement[] = [];
    const visit = (element: FakeElement) => {
      for (const child of element.children) {
        if (child.matches(selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { left: 0, top: 0, width: 0, height: 0 };
  }

  // Focus and events.
  focus(): void {
    const document = this.ownerDocument;
    if (document.activeElement === this) return;
    document.activeElement = this;
    this.dispatch("focusin");
  }
  blur(): void {
    if (this.ownerDocument.activeElement !== this) return;
    this.ownerDocument.activeElement = this.ownerDocument.body;
    this.dispatch("focusout");
  }
  click(): void {
    this.dispatch("click");
  }
  addEventListener(type: string, listener: Listener): void {
    const listeners = this.#listeners.get(type) ?? new Set<Listener>();
    listeners.add(listener);
    this.#listeners.set(type, listeners);
  }
  removeEventListener(type: string, listener: Listener): void {
    this.#listeners.get(type)?.delete(listener);
  }
  /** Dispatches a bubbling event of `type` at this element. */
  dispatch(type: string): void {
    let stopped = false;
    const event = {
      type,
      target: this,
      bubbles: true,
      defaultPrevented: false,
      preventDefault() {
        event.defaultPrevented = true;
      },
      stopPropagation() {
        stopped = true;
      },
    };
    this.#notify(type, event as unknown as Event);
    for (let element = this.parent; element !== null && !stopped; element = element.parent) {
      element.#notify(type, event as unknown as Event);
    }
  }

  #notify(type: string, event: Event): void {
    for (const listener of [...(this.#listeners.get(type) ?? [])]) listener(event);
  }

  #classes(): string[] {
    return (this.getAttribute("class") ?? "").split(/\s+/).filter((token) => token !== "");
  }
  #setClasses(tokens: readonly string[]): void {
    this.setAttribute("class", [...new Set(tokens)].join(" "));
  }
  #child(node: UiNode | string): Child {
    return typeof node === "string" ? this.ownerDocument.createTextNode(node) : node as Child;
  }
}

/** The document: a `body`, focus tracking and element factories. */
export class FakeDocument implements UiDocument {
  readonly body: FakeElement = new FakeElement(this, "body");
  activeElement: FakeElement | null = this.body;
  pointerLockElement: FakeElement | null = null;

  exitPointerLock(): void {
    this.pointerLockElement = null;
  }
  createElement(tagName: string): FakeElement {
    return new FakeElement(this, tagName);
  }
  createElementNS(namespace: string, qualifiedName: string): FakeElement {
    return new FakeElement(this, qualifiedName, namespace);
  }
  createTextNode(data: string): FakeText {
    return new FakeText(this, data);
  }
  querySelectorAll(selector: string): FakeElement[] {
    return [
      ...(this.body.matches(selector) ? [this.body] : []),
      ...this.body.querySelectorAll(selector),
    ];
  }
}

// ---------------------------------------------------------------------------- selectors

/** Splits at `separator` outside brackets, parentheses and quotes. */
function splitOutside(text: string, separator: RegExp): string[] {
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
    else if (depth === 0 && separator.test(char)) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

const SIMPLE =
  /^(\*|[a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]|:not\(([^)]*)\)/g;

/** True when `element` matches one compound selector (no combinators). */
function matchesCompound(element: FakeElement, compound: string): boolean {
  let consumed = 0;
  for (const match of compound.matchAll(SIMPLE)) {
    if (match.index !== consumed) throw new Error(`fake document: unsupported "${compound}"`);
    consumed += match[0].length;
    const [, tag, id, className, attribute, quoted1, quoted2, bare, not] = match;
    const value = quoted1 ?? quoted2 ?? bare;
    if (tag !== undefined && tag !== "*" && element.tagName.toUpperCase() !== tag.toUpperCase()) {
      return false;
    }
    if (id !== undefined && element.id !== id) return false;
    if (className !== undefined && !element.classList.contains(className)) return false;
    if (attribute !== undefined) {
      if (!element.hasAttribute(attribute)) return false;
      if (value !== undefined && element.getAttribute(attribute) !== value) return false;
    }
    if (not !== undefined && matchesCompound(element, not)) return false;
  }
  if (consumed !== compound.length) throw new Error(`fake document: unsupported "${compound}"`);
  return true;
}

/** True when `element` matches `selector` (comma list of descendant chains). */
function matchesSelector(element: FakeElement, selector: string): boolean {
  return splitOutside(selector, /,/).some((chain) => {
    const steps = splitOutside(chain, /\s/);
    if (!matchesCompound(element, steps[steps.length - 1])) return false;
    let step = steps.length - 2;
    for (
      let ancestor = element.parent;
      ancestor !== null && step >= 0;
      ancestor = ancestor.parent
    ) {
      if (matchesCompound(ancestor, steps[step])) step--;
    }
    return step < 0;
  });
}
