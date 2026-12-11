/**
 * Plugin "ui" (M05 contract §16.1, §16.2): the Resource `ui`, the document formats `stringTable`
 * and `glyphSet`, and the Systems `ui.navigation` (phase input, after `input.poll`) and `ui.flush`
 * (postRender, after `input.haptics`), both labelled `ui`. Its `load` loads the String Tables and
 * the Glyph Set of the options (awaited by `start()`).
 *
 * A headless Game given `ui: { document }` gets the full Overlay on a fake root at setup, so
 * Screens, focus groups and localization behave as in the browser; browser Games attach in
 * `start()` through engine glue.
 *
 * @module
 */

import { definePlugin, defineResource, defineSystem, type Plugin, type World } from "@toyart/core";
import type { UiDocument } from "./dom/ui_dom.ts";
import { resolveUiInput } from "./ui_input.ts";
import { glyphSetFormat } from "./glyphs/glyph_set_format.ts";
import { stringTableFormat } from "./localization/string_table_format.ts";
import { createUiRuntime, type UiRuntime, uiRuntimeInternal } from "./ui_runtime.ts";
import type { LoadingScreenFactory } from "./widgets/loading_screen.ts";

declare module "@toyart/core" {
  interface ResourceTypes {
    ui: UiRuntime;
  }
}

/** UI options (createGame and ProjectDefinition; createGame wins per field). */
export interface UiOptions {
  /** Default locale and last fallback for Game strings. Default "en". */
  readonly defaultLocale?: string;
  /** Requested locale when settings hold none (browser: before navigator.languages). */
  readonly locale?: string;
  /** String Table Asset IDs, loaded by the ui Plugin's load (awaited by start()). */
  readonly strings?: readonly string[];
  /** Glyph Set Asset ID; null/absent = engine defaults. */
  readonly glyphs?: string | null;
  /** Replace (factory) or disable (false) the default loading screen. */
  readonly loadingScreen?: LoadingScreenFactory | false;
  /** Headless tests only: a fake document for widgets and Screens (browser Games use the container's). */
  readonly document?: UiDocument;
}

/** Options of createUiPlugin (the default device comes from `input.defaultDevice`). */
export type UiPluginOptions = UiOptions;

/** Resource "ui" (registered by createUiPlugin). TAE1202 when the ui Plugin is missing. */
export function getUi(world: World): UiRuntime {
  return world.resource("ui");
}

const navigation = defineSystem({
  phase: "input",
  doc:
    "Menu navigation of the top modal Screen (menu Actions, repeat, confirm, back) and openOn triggers.",
  after: ["input.poll"],
  labels: ["ui"],
  run(world) {
    uiRuntimeInternal(world.resource("ui")).navigateFrame();
  },
});

const flush = defineSystem({
  phase: "postRender",
  doc:
    "The UI flush: evaluates every Bound Value, then runs DOM reads, then DOM writes (at most one write per target per Frame).",
  after: ["input.haptics"],
  labels: ["ui"],
  run(world) {
    uiRuntimeInternal(world.resource("ui")).flushFrame();
  },
});

/**
 * Where a browser Game's ui runtime lives (engine glue only): the container's document, so widget
 * factories work from createGame on; the Overlay is attached in start() through
 * `uiRuntimeInternal(ui).attachOverlay`, never at setup.
 */
export interface UiBrowserPlatform {
  readonly document: UiDocument | null;
}

/**
 * Plugin "ui": Resource `ui`, the `stringTable` and `glyphSet` formats and Systems
 * `ui.navigation` and `ui.flush`. Needs the style, input and assets Plugins registered before it.
 * Without `browser` (headless Games, tests) a given `options.document` gets the full Overlay on a
 * fake root at setup; with `browser` (engine glue) `ui.document` is the page's document and
 * `options.document` is ignored.
 */
export function createUiPlugin(
  options: UiPluginOptions = {},
  browser?: UiBrowserPlatform,
): Plugin {
  const document = browser !== undefined ? browser.document : options.document ?? null;
  const fakeRoot = browser === undefined && document !== null;
  const UiResource = defineResource("ui", {
    doc:
      "The Game's UI: Overlay Slots, Bound Values, Screens, theme, localization, Glyphs, toasts and dialogs.",
    create: (world: World) =>
      createUiRuntime({
        world,
        input: resolveUiInput(world),
        style: world.resource("style"),
        assets: world.resource("assets"),
        document,
        options,
      }),
  });
  return definePlugin({
    name: "ui",
    doc: "HTML/CSS game UI over the canvas: Overlay, Bound Values, Screens, localization, Glyphs.",
    resources: [UiResource],
    systems: { navigation, flush },
    setup(world) {
      const formats = world.resource("assets").formats;
      formats.register(stringTableFormat);
      formats.register(glyphSetFormat);
      const internal = uiRuntimeInternal(world.resource("ui"));
      // M22 §2.3: on-demand ui modules count in game.work (M24 §3).
      const hasWorkQueues = world.registry.resources().some((resource) =>
        resource.name === "workQueues"
      );
      const unregisterModules = hasWorkQueues
        ? world.resource("workQueues").register(internal.modulesQueue)
        : () => {};
      if (fakeRoot) {
        const root = document!.createElement("div");
        root.setAttribute("data-toyart-overlay", "");
        document!.body?.append(root);
        internal.attachOverlay(root, null);
      }
      return () => {
        unregisterModules();
        internal.dispose();
      };
    },
    async load(world) {
      const ui = world.resource("ui");
      if (options.strings !== undefined) await ui.localization.load(options.strings);
      if (options.glyphs !== undefined) await ui.glyphs.use(options.glyphs);
    },
  });
}
