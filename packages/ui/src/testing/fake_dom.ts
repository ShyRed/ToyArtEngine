/**
 * A test-only fake DOM (M05 contract §20.2): {@link FakeUiDocument}, {@link FakeUiElement} and
 * {@link FakeUiText} satisfy the structural types of `dom/ui_dom.ts` and count every write per kind,
 * so tests assert "one write per change per Frame" (I1) without a browser. No layout: element rects
 * are whatever a test sets on `rect`.
 *
 * Tests only (not exported from mod.ts); import it by relative path.
 *
 * @module
 */

import type { UiDocument, UiElement, UiNode, UiRect, UiText } from "../dom/ui_dom.ts";
import { matchesSelector } from "./fake_selectors.ts";

/** Write counters of one fake element, per kind. */
export interface FakeWriteCounts {
  /** setAttribute / removeAttribute / toggleAttribute calls that changed something. */
  attributes: number;
  /** classList changes. */
  classes: number;
  /** style.setProperty / removeProperty calls. */
  style: number;
  /** textContent assignments. */
  text: number;
  /** Child list changes (append, insertBefore, remove of a child, replaceChildren). */
  children: number;
  /** focus() calls. */
  focus: number;
}

/** A dispatched fake event. */
export interface FakeEvent {
  readonly type: string;
  readonly target: FakeUiElement;
  readonly bubbles: boolean;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  readonly [key: string]: unknown;
}

type FakeChild = FakeUiElement | FakeUiText;
type Listener = (event: Event) => void;

/** Tags that are focusable by default (tabIndex 0 without a tabindex attribute). */
const FOCUSABLE_TAGS: ReadonlySet<string> = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA", "A"]);

abstract class FakeNode {
  /** The parent element, or null when detached. */
  parent: FakeUiElement | null = null;
  constructor(readonly ownerDocument: FakeUiDocument) {}

  get parentElement(): FakeUiElement | null {
    return this.parent;
  }

  get isConnected(): boolean {
    let node: FakeNode | null = this.parent;
    let top: FakeNode | null = null;
    while (node !== null) {
      top = node;
      node = node.parent;
    }
    return top === this.ownerDocument.documentElement;
  }

  remove(): void {
    this.parent?.detachChild(this as unknown as FakeChild);
  }
}

/** A fake Text node; `writes` counts `data` assignments. */
export class FakeUiText extends FakeNode implements UiText {
  #data: string;
  /** Number of `data` writes. */
  writes = 0;

  constructor(document: FakeUiDocument, data: string) {
    super(document);
    this.#data = data;
  }

  get data(): string {
    return this.#data;
  }

  set data(value: string) {
    this.writes += 1;
    this.#data = value;
  }
}

/** A fake element with attributes, classes, style, children, focus and events. */
export class FakeUiElement extends FakeNode implements UiElement {
  readonly tagName: string;
  readonly namespaceURI: string | null;
  readonly writes: FakeWriteCounts = {
    attributes: 0,
    classes: 0,
    style: 0,
    text: 0,
    children: 0,
    focus: 0,
  };
  inert = false;
  /** What getBoundingClientRect returns (tests set it). */
  rect: UiRect = { left: 0, top: 0, width: 0, height: 0 };
  /** The options of the last focus() call. */
  lastFocusOptions: unknown = undefined;
  readonly #attributes = new Map<string, string>();
  readonly #children: FakeChild[] = [];
  readonly #listeners = new Map<string, Set<Listener>>();
  readonly #style = new Map<string, string>();

  constructor(document: FakeUiDocument, tagName: string, namespaceURI: string | null) {
    super(document);
    this.namespaceURI = namespaceURI;
    this.tagName = namespaceURI === null || namespaceURI.endsWith("xhtml")
      ? tagName.toUpperCase()
      : tagName;
  }

  // ------------------------------------------------------------------ attributes

  getAttribute(name: string): string | null {
    return this.#attributes.get(name) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.#attributes.has(name);
  }

  setAttribute(name: string, value: string): void {
    this.writes.attributes += 1;
    this.#attributes.set(name, String(value));
  }

  removeAttribute(name: string): void {
    if (this.#attributes.delete(name)) this.writes.attributes += 1;
  }

  toggleAttribute(name: string, force?: boolean): boolean {
    const on = force ?? !this.#attributes.has(name);
    if (on && !this.#attributes.has(name)) this.setAttribute(name, "");
    if (!on) this.removeAttribute(name);
    return on;
  }

  /** Every attribute (tests). */
  get attributes(): ReadonlyMap<string, string> {
    return this.#attributes;
  }

  get id(): string {
    return this.getAttribute("id") ?? "";
  }

  set id(value: string) {
    this.setAttribute("id", value);
  }

  get tabIndex(): number {
    const attribute = this.getAttribute("tabindex");
    if (attribute !== null) return Number.parseInt(attribute, 10);
    return FOCUSABLE_TAGS.has(this.tagName) ? 0 : -1;
  }

  set tabIndex(value: number) {
    this.setAttribute("tabindex", String(value));
  }

  readonly classList = {
    add: (...tokens: string[]): void => this.#changeClasses(tokens, true),
    remove: (...tokens: string[]): void => this.#changeClasses(tokens, false),
    contains: (token: string): boolean => this.#classes().includes(token),
    toggle: (token: string, force?: boolean): boolean => {
      const on = force ?? !this.#classes().includes(token);
      this.#changeClasses([token], on);
      return on;
    },
  };

  readonly style = {
    setProperty: (name: string, value: string | null): void => {
      this.writes.style += 1;
      if (value === null || value === "") this.#style.delete(name);
      else this.#style.set(name, value);
    },
    removeProperty: (name: string): string => {
      const old = this.#style.get(name) ?? "";
      this.writes.style += 1;
      this.#style.delete(name);
      return old;
    },
    getPropertyValue: (name: string): string => this.#style.get(name) ?? "",
  };

  // ------------------------------------------------------------------ children and text

  get childNodes(): readonly FakeChild[] {
    return this.#children;
  }

  get children(): readonly FakeUiElement[] {
    return this.#children.filter((child): child is FakeUiElement => child instanceof FakeUiElement);
  }

  get firstChild(): FakeChild | null {
    return this.#children[0] ?? null;
  }

  get textContent(): string {
    return this.#children.map((child) =>
      child instanceof FakeUiText ? child.data : child.textContent
    ).join("");
  }

  set textContent(value: string | null) {
    this.writes.text += 1;
    this.#replace(value === null || value === "" ? [] : [this.ownerDocument.createTextNode(value)]);
  }

  append(...nodes: (UiNode | string)[]): void {
    for (const node of nodes) this.#insert(this.#child(node), null);
  }

  prepend(...nodes: (UiNode | string)[]): void {
    const first = this.firstChild;
    for (const node of nodes) this.#insert(this.#child(node), first);
  }

  insertBefore(node: UiNode, child: UiNode | null): UiNode {
    this.#insert(this.#child(node), child as FakeChild | null);
    return node;
  }

  replaceChildren(...nodes: (UiNode | string)[]): void {
    this.#replace(nodes.map((node) => this.#child(node)));
  }

  contains(other: UiNode | null): boolean {
    let node = other as FakeNode | null;
    while (node !== null) {
      if (node === this) return true;
      node = node.parent;
    }
    return false;
  }

  /** Internal: removes `child` from this element's children. */
  detachChild(child: FakeChild): void {
    const index = this.#children.indexOf(child);
    if (index < 0) return;
    this.#children.splice(index, 1);
    child.parent = null;
    this.writes.children += 1;
    if (child instanceof FakeUiElement && child.contains(this.ownerDocument.activeElement)) {
      this.ownerDocument.activeElement = this.ownerDocument.body;
    }
  }

  // ------------------------------------------------------------------ queries

  matches(selector: string): boolean {
    return matchesSelector(this, selector);
  }

  closest(selector: string): FakeUiElement | null {
    if (this.matches(selector)) return this;
    let element = this.parent;
    while (element !== null && !element.matches(selector)) element = element.parent;
    return element;
  }

  querySelectorAll(selector: string): FakeUiElement[] {
    const found: FakeUiElement[] = [];
    const visit = (element: FakeUiElement) => {
      for (const child of element.children) {
        if (child.matches(selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }

  querySelector(selector: string): FakeUiElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  /** A fresh copy of `rect` per call, as browsers allocate one (so allocation gates see it). */
  getBoundingClientRect(): UiRect {
    return { ...this.rect };
  }

  /** `rect.width`, rounded like the real property. */
  get clientWidth(): number {
    return Math.round(this.rect.width);
  }

  /** `rect.height`, rounded like the real property. */
  get clientHeight(): number {
    return Math.round(this.rect.height);
  }

  // ------------------------------------------------------------------ focus and events

  focus(options?: unknown): void {
    this.writes.focus += 1;
    this.lastFocusOptions = options;
    const previous = this.ownerDocument.activeElement;
    this.ownerDocument.activeElement = this;
    if (previous !== this) this.dispatch("focusin");
  }

  blur(): void {
    if (this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = this.ownerDocument.body;
      this.dispatch("focusout");
    }
  }

  click(): void {
    this.dispatch("click");
  }

  addEventListener(type: string, listener: Listener): void {
    const set = this.#listeners.get(type) ?? new Set<Listener>();
    set.add(listener);
    this.#listeners.set(type, set);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.#listeners.get(type)?.delete(listener);
  }

  /** Dispatches a fake event at this element (bubbling unless `bubbles: false`); returns it. */
  dispatch(type: string, init: Readonly<Record<string, unknown>> = {}): FakeEvent {
    let stopped = false;
    const event: FakeEvent = {
      bubbles: true,
      ...init,
      type,
      target: this,
      defaultPrevented: false,
      preventDefault() {
        event.defaultPrevented = true;
      },
      stopPropagation() {
        stopped = true;
      },
    };
    this.#notify(type, event);
    let element = event.bubbles ? this.parent : null;
    while (element !== null && !stopped) {
      element.#notify(type, event);
      element = element.parent;
    }
    return event;
  }

  // ------------------------------------------------------------------ internals

  #notify(type: string, event: FakeEvent): void {
    for (const listener of [...(this.#listeners.get(type) ?? [])]) {
      listener(event as unknown as Event);
    }
  }

  #classes(): string[] {
    return (this.getAttribute("class") ?? "").split(/\s+/).filter((token) => token !== "");
  }

  #changeClasses(tokens: readonly string[], on: boolean): void {
    const classes = this.#classes();
    const next = on
      ? [...classes, ...tokens.filter((token) => !classes.includes(token))]
      : classes.filter((token) => !tokens.includes(token));
    if (next.length === classes.length && next.every((token, i) => token === classes[i])) return;
    this.writes.classes += 1;
    this.#attributes.set("class", next.join(" "));
  }

  #child(node: UiNode | string): FakeChild {
    return typeof node === "string" ? this.ownerDocument.createTextNode(node) : node as FakeChild;
  }

  #insert(child: FakeChild, before: FakeChild | null): void {
    child.parent?.detachChild(child);
    const index = before === null ? -1 : this.#children.indexOf(before);
    if (index < 0) this.#children.push(child);
    else this.#children.splice(index, 0, child);
    child.parent = this;
    this.writes.children += 1;
  }

  #replace(children: readonly FakeChild[]): void {
    for (const child of [...this.#children]) this.detachChild(child);
    for (const child of children) this.#insert(child, null);
  }
}

/** A fake document: `documentElement` > `body`, focus tracking and pointer lock stand-ins. */
export class FakeUiDocument implements UiDocument {
  readonly documentElement: FakeUiElement;
  readonly body: FakeUiElement;
  activeElement: FakeUiElement | null;
  pointerLockElement: FakeUiElement | null = null;
  /** exitPointerLock() calls. */
  exitPointerLockCalls = 0;

  constructor() {
    this.documentElement = new FakeUiElement(this, "html", null);
    this.body = new FakeUiElement(this, "body", null);
    this.documentElement.append(this.body);
    this.activeElement = this.body;
  }

  exitPointerLock(): void {
    this.exitPointerLockCalls += 1;
    this.pointerLockElement = null;
  }

  createElement(tagName: string): FakeUiElement {
    return new FakeUiElement(this, tagName, null);
  }

  createElementNS(namespace: string, qualifiedName: string): FakeUiElement {
    return new FakeUiElement(this, qualifiedName, namespace);
  }

  createTextNode(data: string): FakeUiText {
    return new FakeUiText(this, data);
  }

  querySelectorAll(selector: string): FakeUiElement[] {
    return this.documentElement.querySelectorAll(selector);
  }
}
