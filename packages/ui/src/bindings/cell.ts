/**
 * UI cells (M05 contract §3.2): plain boxes for UI-owned state (a selected tab, a draft text) that
 * selectors read. Setting a cell writes no DOM; the next flush picks it up.
 *
 * @module
 */

/** UI-owned state for selectors; setting a cell writes no DOM (the next flush does). */
export interface UiCell<T> {
  /** The current value; assigning it is the same as set(). */
  value: T;
  /** Replaces the value (no DOM write; selectors reading it see it in the next flush). */
  set(value: T): void;
  /** Sets the value to `change(value)`. */
  update(change: (value: T) => T): void;
  /** Increments on every set that changes the value (Object.is). */
  readonly version: number;
  /** Name in logs and automation (the `label` option of ui.cell). */
  readonly label: string;
}

/** The cell implementation: a class, so reading `value` in a selector is a fast accessor. */
class Cell<T> implements UiCell<T> {
  readonly label: string;
  #value: T;
  #version = 0;

  constructor(initial: T, label: string) {
    this.#value = initial;
    this.label = label;
  }

  get value(): T {
    return this.#value;
  }

  set value(value: T) {
    this.set(value);
  }

  get version(): number {
    return this.#version;
  }

  set(value: T): void {
    if (Object.is(this.#value, value)) return;
    this.#value = value;
    this.#version += 1;
  }

  update(change: (value: T) => T): void {
    this.set(change(this.#value));
  }
}

/** A new cell holding `initial`. */
export function createCell<T>(initial: T, label: string): UiCell<T> {
  return new Cell(initial, label);
}
