/**
 * Keycap labels (M05 contract §9.3): the character a key produces on the Player's layout
 * (`navigator.keyboard.getLayoutMap()` where it resolves), else the code's own character; a single
 * letter is uppercased with the resolved locale (real Chromium reports "k"). Named keys (Space,
 * Enter, arrows, F-keys, numpad) are not handled here: `ui.glyphs` names them through
 * `engine.keycap.<code>`.
 *
 * The layout map is queried at attach, on the window's `focus` event and on the keyboard's
 * `layoutchange` event where it exists; a rejection or a missing API keeps the code labels
 * silently. `onChange` runs only when a label actually changed.
 *
 * @module
 */

import { CONTROL_IDS, controlShape, isCharacterKey } from "./control_shapes.ts";

/** What a layout map offers (`KeyboardLayoutMap` is map-like). */
export interface KeyboardLayoutMapLike {
  get(code: string): string | undefined;
}

/** `navigator.keyboard` where it exists (Chromium). */
export interface KeyboardLike {
  getLayoutMap(): Promise<KeyboardLayoutMapLike>;
  addEventListener?(type: "layoutchange", listener: () => void): void;
  removeEventListener?(type: "layoutchange", listener: () => void): void;
}

/** The window the labels follow (the Overlay document's `defaultView`). */
export interface LayoutHost {
  readonly navigator?: { readonly keyboard?: KeyboardLike };
  addEventListener?(type: "focus", listener: () => void): void;
  removeEventListener?(type: "focus", listener: () => void): void;
}

/** Character key codes (`Key*`, `Digit*`, punctuation): the codes a layout can relabel. */
export const CHARACTER_CODES: readonly string[] = CONTROL_IDS.filter(isCharacterKey);

const SINGLE_LETTER = /^\p{L}$/u;

/** The keycap label of a character key without a layout map (`KeyE` -> "E", `Digit1` -> "1"). */
export function codeLabel(code: string, locale: string): string {
  const shape = controlShape(code);
  const char = shape?.kind === "key" ? shape.char : undefined;
  return char === undefined ? code : layoutLabel(char, locale);
}

/** A produced character as a keycap label: a single letter uppercased with `locale`. */
export function layoutLabel(character: string, locale: string): string {
  return SINGLE_LETTER.test(character) ? character.toLocaleUpperCase(locale) : character;
}

/** Layout-aware labels of the character keys of one runtime. */
export class KeyboardLabels {
  readonly #onChange: () => void;
  /** Produced characters by code from the last layout map (empty: code labels). */
  #characters = new Map<string, string>();
  #host: LayoutHost | null = null;
  #keyboard: KeyboardLike | null = null;
  #refreshes = 0;
  readonly #refresh = () => {
    this.refresh();
  };

  constructor(onChange: () => void) {
    this.#onChange = onChange;
  }

  /** The label of a character key: the layout's character (uppercased letter) or the code's. */
  label(code: string, locale: string): string {
    const produced = this.#characters.get(code);
    return produced === undefined ? codeLabel(code, locale) : layoutLabel(produced, locale);
  }

  /** Starts following `host`'s layout map (null: code labels only) and queries it once. */
  attach(host: LayoutHost | null): Promise<void> {
    this.detach();
    this.#host = host;
    this.#keyboard = host?.navigator?.keyboard ?? null;
    host?.addEventListener?.("focus", this.#refresh);
    this.#keyboard?.addEventListener?.("layoutchange", this.#refresh);
    return this.refresh();
  }

  /** Stops listening (labels stay as they are). */
  detach(): void {
    this.#host?.removeEventListener?.("focus", this.#refresh);
    this.#keyboard?.removeEventListener?.("layoutchange", this.#refresh);
    this.#host = null;
    this.#keyboard = null;
  }

  /** Queries the layout map again; a rejection or a missing API changes nothing. */
  async refresh(): Promise<void> {
    const keyboard = this.#keyboard;
    if (keyboard === null || typeof keyboard.getLayoutMap !== "function") return;
    const refresh = ++this.#refreshes;
    let map: KeyboardLayoutMapLike;
    try {
      map = await keyboard.getLayoutMap();
    } catch {
      return;
    }
    if (refresh !== this.#refreshes || keyboard !== this.#keyboard) return;
    const next = new Map<string, string>();
    for (const code of CHARACTER_CODES) {
      const produced = map.get(code);
      if (typeof produced === "string" && produced !== "") next.set(code, produced);
    }
    if (sameEntries(next, this.#characters)) return;
    this.#characters = next;
    this.#onChange();
  }
}

function sameEntries(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) if (b.get(key) !== value) return false;
  return true;
}
