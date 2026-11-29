/**
 * Automation additions of M05 (contract §16.4; `ToyArtAutomation` stays `version: 1`): UI state,
 * locale, Glyphs, Bindings, settings, Bound write counts, Screens and Console Commands. Everything
 * that crosses it is JSON.
 *
 * `ui().focused` describes the element focused inside this Game's Overlay (its Screen, id, String
 * Table key, role and text), which is how e2e walks assert keyboard and gamepad navigation.
 *
 * @module
 */

import { formatBinding, parseBindingString } from "@toyart/input";
import { type UiElement, type UiRuntime, uiRuntimeInternal } from "@toyart/ui";
import type { AutomationHost } from "./automation.ts";

/** The M05 automation methods (merged into ToyArtAutomation). */
export interface UiAutomation {
  /** UI state snapshot (JSON-safe). */
  ui(): {
    screens: string[];
    contexts: string[];
    /** The focused element inside the Overlay: its Screen, id, data-toy-text key (a Choice Stepper reports its label's key), role and text. */
    focused:
      | {
        screen: string | null;
        id: string | null;
        key: string | null;
        role: string | null;
        text: string;
      }
      | null;
    locale: string;
    locales: string[];
    device: string;
    theme: string;
    glyphSet: string | null;
    flushes: number;
    toasts: number;
  };
  /** `localization.setLocale(locale)` (persisted through settings like a Player's choice). */
  setLocale(locale: string): void;
  /** What a <toy-glyph> for this target shows now. */
  glyph(target: string): { device: string; control: string | null; label: string };
  /** Current Bindings of every target as canonical strings. */
  bindings(): Record<string, string[]>;
  /**
   * `input.bindings.rebind` with a canonical Binding string (`formatBinding` form: a control id
   * such as "KeyK" or "Gamepad.South", "WASD", "2d:KeyI/KeyK/KeyJ/KeyL", "1d:Minus/Equal"). Returns
   * the result as JSON (`target` and `reservedBy` null when absent).
   */
  rebind(
    target: string,
    binding: string,
    options?: { part?: string; onConflict?: "refuse" | "swap" | "unbind" },
  ): {
    applied: boolean;
    conflicts: {
      kind: string;
      control: string;
      target: string | null;
      context: string;
      reservedBy: string | null;
    }[];
  };
  /** `input.bindings.reset(target)`: one target, or every target when omitted. */
  resetBindings(target?: string): void;
  /** `input.bindings.applyPreset(name)` (TAE3014 for an unknown name). */
  applyBindingPreset(name: string): void;
  /** A JSON copy of `settings.value` (the Local Settings document). */
  settings(): Record<string, unknown>;
  /**
   * `settings.update(patch)`: a deep partial settings document, for example
   * `{ theme: "storybook" }` or `{ accessibility: { reduceMotion: "on" } }` (TAE9013 when invalid).
   */
  updateSettings(patch: Record<string, unknown>): void;
  /** Watcher calls of the Bound with this label (mutation-count tests); 0 when unknown. */
  boundWrites(label: string): number;
  /** Pops the top Screen. */
  popScreen(): void;
  /** Runs one Console Command line (`game.commands.run`); never throws. */
  runCommand(
    line: string,
  ): Promise<{ ok: boolean; output: string; error?: { code: string; message: string } }>;
}

/** The `focused` entry of {@link UiAutomation.ui}. */
export type FocusedElementInfo = NonNullable<ReturnType<UiAutomation["ui"]>["focused"]>;

/** Implicit ARIA roles of the native focusables Screens use (explicit `role` wins). */
const IMPLICIT_ROLES: Readonly<Record<string, string>> = {
  BUTTON: "button",
  A: "link",
  SELECT: "combobox",
  TEXTAREA: "textbox",
};

/** The String Table key that names `element`: its own, its label's (a Choice Stepper), or a child's. */
function keyOf(element: UiElement, ui: UiRuntime): string | null {
  const own = element.getAttribute("data-toy-text");
  if (own !== null) return own;
  const labelledBy = element.getAttribute("aria-labelledby");
  if (labelledBy !== null) {
    const label = ui.document?.querySelectorAll(`[id="${labelledBy}"]`)[0] ?? null;
    const key = label?.getAttribute("data-toy-text") ?? null;
    if (key !== null) return key;
  }
  return element.querySelector("[data-toy-text]")?.getAttribute("data-toy-text") ?? null;
}

/**
 * The element focused inside this Game's Overlay, described for automation; null when focus is
 * elsewhere (the page, another Game) or the Overlay is not attached.
 */
export function focusedElementInfo(ui: UiRuntime): FocusedElementInfo | null {
  const active = ui.document?.activeElement as UiElement | null | undefined;
  const root = ui.layer("modal")?.closest("[data-toyart-overlay]") ?? null;
  if (active === null || active === undefined || root === null || !root.contains(active)) {
    return null;
  }
  const tag = ((active as { tagName?: string }).tagName ?? "").toUpperCase();
  const type = active.getAttribute("type");
  const role = active.getAttribute("role") ??
    (tag === "INPUT"
      ? (type === "range" ? "slider" : type === "checkbox" ? "checkbox" : "textbox")
      : IMPLICIT_ROLES[tag] ?? null);
  return {
    screen: active.closest("[data-toy-screen]")?.getAttribute("data-toy-screen") ?? null,
    id: active.id === "" ? null : active.id,
    key: keyOf(active, ui),
    role,
    text: (active.textContent ?? "").replace(/\s+/g, " ").trim(),
  };
}

/** Builds the M05 automation methods for a Game (`guard` records errors and checks the state). */
export function createUiAutomation(
  host: AutomationHost,
  guard: <T>(method: string, fn: () => T) => T,
): UiAutomation {
  const game = host.game;
  return {
    ui: () =>
      guard("ui", () => {
        const ui = game.ui;
        const device = game.input.device === "none" ? game.input.defaultDevice : game.input.device;
        return {
          screens: [...ui.screens.names],
          contexts: [...game.input.contexts.stack],
          focused: focusedElementInfo(ui),
          locale: ui.localization.locale,
          locales: [...ui.localization.locales],
          device,
          theme: ui.theme.source,
          glyphSet: ui.glyphs.set,
          flushes: ui.flushes,
          toasts: ui.toasts.count,
        };
      }),
    setLocale: (locale) => guard("setLocale", () => game.ui.localization.setLocale(locale)),
    glyph: (target) =>
      guard("glyph", () => {
        const input = game.input;
        const device = input.device === "none" ? input.defaultDevice : input.device;
        const control = input.bindings.glyphControl(target as never, device);
        return {
          device,
          control: control === null ? null : formatBinding(control),
          label: control === null ? "?" : game.ui.glyphs.label(control),
        };
      }),
    bindings: () =>
      guard("bindings", () => {
        const result: Record<string, string[]> = {};
        for (const target of game.input.bindings.targets) {
          result[target] = game.input.bindings.of(target).map(formatBinding);
        }
        return result;
      }),
    rebind: (target, binding, options) =>
      guard("rebind", () => {
        const result = game.input.bindings.rebind(
          target as never,
          parseBindingString(binding),
          options as never,
        );
        const conflicts = result.applied ? [] : result.conflicts;
        return {
          applied: result.applied,
          conflicts: conflicts.map((conflict) => ({
            kind: conflict.kind,
            control: formatBinding(conflict.control),
            target: conflict.target,
            context: conflict.context,
            reservedBy: conflict.reservedBy,
          })),
        };
      }),
    resetBindings: (target) =>
      guard("resetBindings", () => game.input.bindings.reset(target as never)),
    applyBindingPreset: (name) =>
      guard("applyBindingPreset", () => game.input.bindings.applyPreset(name)),
    settings: () =>
      guard(
        "settings",
        () => JSON.parse(JSON.stringify(game.settings.value)) as Record<string, unknown>,
      ),
    updateSettings: (patch) => guard("updateSettings", () => game.settings.update(patch as never)),
    boundWrites: (label) =>
      guard("boundWrites", () => uiRuntimeInternal(game.ui).boundWrites(label)),
    popScreen: () => guard("popScreen", () => game.ui.screens.pop()),
    runCommand: (line) => {
      host.assertUsable("__toyart.runCommand()");
      return game.commands.run(line).then((result) => ({ ...result }));
    },
  };
}
