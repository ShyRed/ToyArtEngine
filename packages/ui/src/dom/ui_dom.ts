/**
 * Structural subsets of the DOM interfaces the ui runtime uses (M05 contract §4.2), so real DOM
 * nodes and the test fakes of `src/testing/fake_dom.ts` both satisfy them and the whole core runs
 * headless under `deno test`.
 *
 * The split between {@link UiBaseElement} (what every `Element` has) and {@link UiElement} (plus
 * `style`, `focus`, `tabIndex`: what HTML and SVG elements add) keeps `document.activeElement`,
 * `children` and query results assignable from the real DOM types.
 *
 * @module
 */

/** A node: something with a parent that can be appended. Real `Node`s satisfy it. */
export interface UiNode {
  readonly isConnected: boolean;
  readonly parentElement: UiElement | null;
}

/** A Text node: `data` is the only thing writers touch. */
export interface UiText extends UiNode {
  data: string;
  remove(): void;
}

/** `element.style` as the runtime uses it. */
export interface UiStyle {
  setProperty(name: string, value: string | null, priority?: string): void;
  removeProperty(name: string): string;
  getPropertyValue(name: string): string;
}

/** `element.classList` as the runtime uses it. */
export interface UiClassList {
  add(...tokens: string[]): void;
  remove(...tokens: string[]): void;
  contains(token: string): boolean;
  toggle(token: string, force?: boolean): boolean;
}

/** A layout box (CSS px). */
export interface UiRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** What every element has (real `Element`s satisfy it). */
export interface UiBaseElement extends UiNode {
  readonly tagName: string;
  readonly namespaceURI: string | null;
  id: string;
  textContent: string | null;
  readonly classList: UiClassList;
  readonly firstChild: UiNode | null;
  readonly childNodes: ArrayLike<UiNode>;
  readonly children: ArrayLike<UiBaseElement>;
  remove(): void;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  removeAttribute(name: string): void;
  toggleAttribute(name: string, force?: boolean): boolean;
  hasAttribute(name: string): boolean;
  append(...nodes: (UiNode | string)[]): void;
  prepend(...nodes: (UiNode | string)[]): void;
  insertBefore(node: UiNode, child: UiNode | null): UiNode;
  replaceChildren(...nodes: (UiNode | string)[]): void;
  contains(other: UiNode | null): boolean;
  closest(selector: string): UiElement | null;
  matches(selector: string): boolean;
  querySelector(selector: string): UiElement | null;
  querySelectorAll(selector: string): ArrayLike<UiElement>;
  /** Allocates a rect in browsers: read it only when the layout may have changed. */
  getBoundingClientRect(): UiRect;
  /** Inner layout size (CSS px, integers); reading it allocates nothing. Absent on some fakes. */
  readonly clientWidth?: number;
  readonly clientHeight?: number;
  addEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: boolean | EventListenerOptions,
  ): void;
}

/** An HTML (or SVG) element: adds style, focus and tab order. */
export interface UiElement extends UiBaseElement {
  tabIndex: number;
  /** HTML elements only (absent on SVG). */
  inert?: boolean;
  readonly style: UiStyle;
  focus(options?: FocusOptions & { readonly focusVisible?: boolean }): void;
  blur(): void;
  /** HTML elements only (absent on SVG). */
  click?(): void;
}

/** The document the runtime creates elements in (the container's `ownerDocument`, or a fake). */
export interface UiDocument {
  readonly activeElement: UiBaseElement | null;
  readonly body: UiElement | null;
  /** The element holding pointer lock, where supported. */
  readonly pointerLockElement?: UiBaseElement | null;
  exitPointerLock?(): void;
  createElement(tagName: string): UiElement;
  createElementNS(namespace: string, qualifiedName: string): UiElement;
  createTextNode(data: string): UiText;
  querySelectorAll(selector: string): ArrayLike<UiElement>;
}
