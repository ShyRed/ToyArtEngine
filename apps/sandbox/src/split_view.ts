/**
 * The milestone demo of the Style System (M03 contract §13.2): `index.html?view=split` shows three
 * Games of `referenceDiorama` side by side, Diorama, Storybook and a 50/50 Preset Blend, the last
 * one driven by the blend slider and the "Animate 2 s" button of `style_controls.ts`.
 *
 * `referenceDiorama` carries `style: "diorama"`, which its load applies after `createGame`'s style,
 * so each pane sets its own style again after `start()`.
 *
 * No pane pins its camera: the shipped presets share their camera numbers (§11.3), so all three
 * frame the toy table identically. Pane 3 owns the page-level services: it alone keeps the page's
 * `automation`/`debug` defaults and URL options (so `window.__toyart`, the F3/F4 dev keys and the
 * debug overlay belong to it); panes 1 and 2 run with `automation: false`, `debug: false`,
 * `urlOptions: false` and receive the page's `?renderer=` and `?quality=` explicitly, so all three
 * draw on the same backend; without `?quality=` every pane uses {@link PANE_QUALITY}. Panes 1 and 2
 * keep their Local Settings in memory (M05 §16.6), so only pane 3 reads and writes the page's
 * stored settings; no pane gets the sandbox UI Plugin (no HUD, no pause Screen). Public engine API
 * only.
 *
 * @module
 */

import {
  type BrowserGame,
  createGame,
  isToyArtError,
  QUALITY_LEVELS,
  type QualityLevel,
  type RendererPreference,
  type StyleSpec,
} from "@toyart/engine";
import { sandboxLevels } from "./levels/levels_by_name.ts";
import { sandboxInputOptions } from "./sandbox_input.ts";
import { sandboxPlugins } from "./sandbox_plugins.ts";
import { mountStyleControls, sliderBlend } from "./style_controls.ts";

/** The page options the split view forwards to panes 1 and 2. */
export interface SplitViewPageOptions {
  readonly renderer?: RendererPreference;
  readonly quality?: "auto" | QualityLevel;
}

/** What one pane's Game is created with (besides its container). */
export interface SplitPaneSpec {
  /** Shown above the pane. */
  readonly label: string;
  readonly level: "referenceDiorama";
  readonly style: StyleSpec;
  /** Undefined: the page defaults (pane 3 only). */
  readonly automation?: boolean;
  readonly debug?: boolean;
  readonly urlOptions?: boolean;
  readonly renderer?: RendererPreference;
  readonly quality?: "auto" | QualityLevel;
  /** Where the pane keeps its Local Settings; undefined: the page default (pane 3 only). */
  readonly settings?: { readonly storage: "memory" };
}

/**
 * Quality Preset of every pane unless the page sets `?quality=`. Fixed instead of "auto": three
 * Games on one page run slowly enough to trip the step-down monitor, which would switch panes at
 * different times and compare styles at different Quality Presets.
 */
export const PANE_QUALITY = "high";

/** The three panes: Diorama, Storybook, and the 50/50 blend that owns the page-level services. */
export function splitViewPanes(page: SplitViewPageOptions): readonly SplitPaneSpec[] {
  const quiet = {
    automation: false,
    debug: false,
    urlOptions: false,
    settings: { storage: "memory" } as const,
    ...(page.renderer === undefined ? {} : { renderer: page.renderer }),
    quality: page.quality ?? PANE_QUALITY,
  };
  return [
    { label: "Diorama", level: "referenceDiorama", style: "diorama", ...quiet },
    { label: "Storybook", level: "referenceDiorama", style: "storybook", ...quiet },
    // Pane 3 reads the URL itself, so ?quality= still wins over this option.
    {
      label: "Preset Blend",
      level: "referenceDiorama",
      style: sliderBlend(0.5),
      quality: PANE_QUALITY,
    },
  ];
}

const RENDERERS: readonly string[] = ["auto", "webgpu", "webgl2"];
const QUALITIES: readonly string[] = ["auto", ...QUALITY_LEVELS];

/** `?renderer=` and `?quality=` of the page, when valid (pane 3 validates and logs them itself). */
export function pageOptionsFrom(params: URLSearchParams): SplitViewPageOptions {
  const renderer = params.get("renderer");
  const quality = params.get("quality");
  return {
    ...(renderer !== null && RENDERERS.includes(renderer)
      ? { renderer: renderer as RendererPreference }
      : {}),
    ...(quality !== null && QUALITIES.includes(quality)
      ? { quality: quality as SplitViewPageOptions["quality"] }
      : {}),
  };
}

const LAYOUT_CSS = `
[data-split-view] { display: flex; gap: 8px; height: 100%; padding: 8px; box-sizing: border-box; }
[data-split-pane] { position: relative; flex: 1 1 0; min-width: 0; border-radius: 12px; overflow: hidden; }
[data-split-label] { position: absolute; top: 8px; left: 10px; z-index: 2; pointer-events: none;
  font: 600 13px system-ui, sans-serif; color: #3b3552; background: #fff4dee6; padding: 2px 8px;
  border-radius: 8px; }
@media (max-width: 720px) { [data-split-view] { flex-direction: column; } }
`;

/** Create the three panes inside `root`, start them and mount the controls on pane 3. */
export async function startSplitView(
  root: HTMLElement,
  page: SplitViewPageOptions,
): Promise<readonly BrowserGame[]> {
  const doc = root.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = LAYOUT_CSS;
  doc.head.append(style);
  const view = doc.createElement("div");
  view.setAttribute("data-split-view", "");
  root.append(view);

  const specs = splitViewPanes(page);
  const games = specs.map((spec, index) => {
    const pane = doc.createElement("div");
    pane.setAttribute("data-split-pane", String(index + 1));
    const label = doc.createElement("div");
    label.setAttribute("data-split-label", "");
    label.textContent = spec.label;
    pane.append(label);
    view.append(pane);
    const { label: _label, level, ...options } = spec;
    return createGame({
      container: pane,
      perspective: "topDown",
      plugins: sandboxPlugins,
      input: sandboxInputOptions,
      level: sandboxLevels[level],
      ...options,
    });
  });
  const results = await Promise.allSettled(games.map((game) => game.start()));
  results.forEach((result, index) => {
    // referenceDiorama's own `style: "diorama"` applies at its load, after createGame's style, so
    // each pane sets its style again once the Level is in.
    if (result.status === "fulfilled") return games[index].style.set(specs[index].style);
    const error = result.reason;
    games[index].log.error(
      isToyArtError(error) ? error : `split view pane ${index + 1} failed to start: ${error}`,
    );
  });
  const pane3 = view.querySelector<HTMLElement>('[data-split-pane="3"]')!;
  mountStyleControls(pane3, games);
  return games;
}
