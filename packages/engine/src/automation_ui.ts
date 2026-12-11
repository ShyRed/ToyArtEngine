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
import type { BrowserGame } from "./game.ts";
import type { UiCaseScreen } from "./automation/ui_case_states.ts";

/** The UI state snapshot of `__toyart.ui()` (JSON-safe). */
export interface UiSnapshot {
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
}

/**
 * `__toyart.ui`: called, the UI state snapshot; since M22 (§19.1) it also carries `openScreen`,
 * which opens the fixed UI state of a QA-23 visual case (`automation/ui_case_states.ts`).
 */
export interface UiAutomationCall {
  /** UI state snapshot (JSON-safe). */
  (): UiSnapshot;
  /**
   * Opens a QA-23 UI state: the default title, pause or settings Screen, the loading screen frozen
   * at 0.6, a HUD kit v2 sample with fixed values, or a scripted dialogue line fully revealed.
   * Resolves once it is opened (it shows from the next UI flush).
   */
  openScreen(screen: UiCaseScreen): Promise<void>;
  /**
   * Holds the frame loop still (`true`, `game.frameRate.holdStill()`) or releases that hold
   * (`false`) for a page capture: while held, the loop works Frames only on request, so a page
   * screenshot reuses the last Frame instead of competing with new ones (a SwiftShader Frame takes
   * about a second). Holding twice keeps one hold; a headless Game has no loop and ignores it.
   */
  holdStill(held: boolean): void;
}

/** The M05 automation methods (merged into ToyArtAutomation). */
export interface UiAutomation {
  /** UI state snapshot (JSON-safe); `ui.openScreen` opens a QA-23 UI state (M22 §19.1). */
  readonly ui: UiAutomationCall;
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
export type FocusedElementInfo = NonNullable<UiSnapshot["focused"]>;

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
  let releaseStill: (() => void) | null = null;
  return {
    ui: Object.assign(
      (): UiSnapshot =>
        guard("ui", () => {
          const ui = game.ui;
          const input = game.input;
          const device = input.device === "none" ? input.defaultDevice : input.device;
          return {
            screens: [...ui.screens.names],
            contexts: [...input.contexts.stack],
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
      {
        async openScreen(screen: UiCaseScreen): Promise<void> {
          host.assertUsable("__toyart.ui.openScreen()");
          const { openUiCaseScreen, UI_CASE_SCREENS } = await loadUiCaseStates();
          if (!(UI_CASE_SCREENS as readonly string[]).includes(screen)) {
            throw new Error(
              `__toyart.ui.openScreen(): unknown screen "${screen}" (${
                UI_CASE_SCREENS.join(", ")
              })`,
            );
          }
          await guard("ui.openScreen", () => openUiCaseScreen(game, screen));
        },
        holdStill(held: boolean): void {
          guard("ui.holdStill", () => {
            if (!held) {
              releaseStill?.();
              releaseStill = null;
              return;
            }
            const frameRate = (game as Partial<BrowserGame>).frameRate;
            if (releaseStill === null && frameRate !== undefined) {
              releaseStill = frameRate.holdStill();
            }
          });
        },
      },
    ),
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

/**
 * Loads `automation/ui_case_states.ts`. The `import()` sits behind a literal condition Vite folds
 * away (the `editor_loader.ts` pattern): `__toyart` exists only in dev and automation builds, and
 * the module's import edges into the default Screens and the kit dialogue made the bundler move
 * about 6 kB of shared ui code into eager chunks of plain production builds (`check:bundle`).
 */
function loadUiCaseStates(): Promise<typeof import("./automation/ui_case_states.ts")> {
  if (
    // @ts-expect-error: Vite replaces import.meta.env at build time; Deno does not declare it.
    import.meta.env?.DEV !== false ||
    // @ts-expect-error: as above.
    import.meta.env?.VITE_TOYART_AUTOMATION === "true"
  ) {
    return import("./automation/ui_case_states.ts");
  }
  return Promise.reject(
    new Error("__toyart.ui.openScreen() needs a dev or automation build (M22 §19.1)"),
  );
}
