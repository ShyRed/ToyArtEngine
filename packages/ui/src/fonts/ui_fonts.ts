/**
 * `ui.fonts` (UI-20, M22 contract §4.4): inserts the `@font-face` rules of the bundled fonts once
 * per family, preloads their Latin files and tracks the loads.
 *
 * - `load(roles)` inserts one `<style data-toyart-fonts="<family>">` per family (the vendored
 *   subsets with their `unicode-range`, plus the metric-matched fallback face) and a
 *   `<link rel="preload" as="font" type="font/woff2" crossorigin>` for each preload (Latin) file,
 *   then asks `document.fonts.load` for the family with a Latin sample. The Player file table and
 *   the `@font-face` writer load with the first `load` (`font_faces_lazy.ts`), and Studio roles
 *   (`ui`, `mono`) use the table the Studio Theme registers ({@link registerStudioFontFiles}), so
 *   none of them is eager JavaScript and the Player bundle never references Inter or JetBrains
 *   Mono (§2.3).
 * - A failed load logs TAE2026 once per file and keeps the fallback face; the file is listed in
 *   `failed`.
 * - The fonts part follows `ui.theme.readableFont`: the readable role loads in the first write
 *   pass it is on (one boolean read per Frame, nothing allocated).
 * - Its {@link UiFontsPart.queue} counts family loads in flight; the engine registers it as the
 *   Work Queue `fonts` (M24 §3).
 * - Headless (no `document.fonts`): `load` resolves at once and `check` returns false.
 * - The inserted `<style>` and `<link>` elements belong to the runtime: `dispose` (Game stop)
 *   removes them, so a page that creates another Game does not collect a second set.
 * - The Studio roles load with the Studio Theme: the editor shell and the Tool Dock call
 *   `ui.fonts.load(["ui", "mono"])` when they mount, so `check`, `failed` and the Work Queue
 *   cover the Studio fonts too.
 *
 * @module
 */

import { getLogger, type WorkQueue } from "@toyart/core";
import type { UiFramePart } from "../bindings/flush.ts";
import { FONT_FAMILIES } from "./font_families.ts";
import type { FontFaceFile, FontRole } from "./font_types.ts";

/** How long the loading Screen and the first playable Frame wait for the fonts, s (TUNED, §4.4). */
export const FONT_LOAD_WAIT_S = 3;

/** The Latin sample `load` and `check` ask for. */
const LATIN_SAMPLE = "Aa";

/** The fonts control (`ui.fonts`). */
export interface UiFonts {
  /** Inserts the @font-face rules for `roles` (once) and starts loading their preload files. */
  load(roles: readonly FontRole[]): Promise<void>;
  /** `document.fonts.check` for a role's family at 16 px with a Latin sample. */
  check(role: FontRole): boolean;
  /** Files of loaded roles whose load failed (the fallback stays in use). */
  readonly failed: readonly string[];
}

/** The part of `document.fonts` the loader uses. */
export interface FontFaceSetLike {
  load(font: string, text?: string): Promise<readonly { readonly status?: string }[]>;
  check(font: string, text?: string): boolean;
}

/** The elements the loader inserts (real `HTMLStyleElement` / `HTMLLinkElement` satisfy it). */
interface FontHeadElement {
  setAttribute(name: string, value: string): void;
  textContent: string | null;
  /** Removes the element from the head (the part's `dispose`). */
  remove?(): void;
}

/** The part of `document` the loader uses; every member is optional so fakes and headless work. */
export interface FontDocument {
  readonly head?: { append(node: never): void } | null;
  createElement?(tagName: string): FontHeadElement;
  readonly fonts?: FontFaceSetLike;
}

/** The fonts part of the ui runtime. */
export interface UiFontsPart extends UiFramePart {
  readonly fonts: UiFonts;
  /** Family loads in flight: the engine registers it as the Work Queue `fonts`. */
  readonly queue: WorkQueue;
}

/** What {@link createUiFonts} needs. */
export interface UiFontsDeps {
  /** The container's document, a fake, or null headless. */
  readonly document: FontDocument | null;
  /** Read once per Frame: the readable role loads when it turns on. */
  readableFont(): boolean;
  /** The Studio file table; default the table the Studio Theme registered (§2.3). */
  readonly studioFiles?: () => Promise<readonly FontFaceFile[]>;
}

const STUDIO_ROLES: readonly FontRole[] = ["ui", "mono"];

/** The Player file table and the `@font-face` writer: a separate chunk, loaded by the first `load`. */
const importFaces = () => import("./font_faces_lazy.ts");

/** The Player file table. */
const importPlayerFiles = (): Promise<readonly FontFaceFile[]> =>
  importFaces().then((module) => module.PLAYER_FONT_FILES);

/**
 * The Studio file table the Studio Theme registered; empty until the editor or the dev tools build
 * the Studio Theme CSS. A dynamic import of `studio_font_faces.g.ts` here would make every plain
 * production build emit Inter and JetBrains Mono (§2.3), so the table comes from the Studio side.
 */
let registeredStudioFiles: readonly FontFaceFile[] = [];

/**
 * Internal (called by `studioThemeCss()`): registers the Studio file table that Studio roles
 * (`ui`, `mono`) load through the default `studioFiles`. Before it, a Studio role keeps its
 * fallback face.
 */
export function registerStudioFontFiles(files: readonly FontFaceFile[]): void {
  registeredStudioFiles = files;
}

/** The default Studio file table: whatever the Studio Theme registered (no import of its own). */
const registeredStudioTable = (): Promise<readonly FontFaceFile[]> =>
  Promise.resolve(registeredStudioFiles);

/** Creates the fonts part of one runtime. */
export function createUiFonts(deps: UiFontsDeps): UiFontsPart {
  const document = deps.document;
  const studioFiles = deps.studioFiles ?? registeredStudioTable;
  /** Family -> its load (inserted once). */
  const families = new Map<string, Promise<void>>();
  const failed: string[] = [];
  const reported = new Set<string>();
  let pending = 0;
  let completed = 0;
  let idleWaiters: (() => void)[] = [];
  let readableRequested = false;
  /** The `<style>` and `<link>` elements this runtime inserted (removed by `dispose`). */
  const inserted: FontHeadElement[] = [];
  let disposed = false;

  const settleOne = () => {
    pending -= 1;
    completed += 1;
    if (pending > 0) return;
    const waiters = idleWaiters;
    idleWaiters = [];
    for (const resolve of waiters) resolve();
  };

  const insert = (family: string, files: readonly FontFaceFile[], css: string) => {
    const head = document?.head ?? null;
    const create = document?.createElement;
    if (head === null || create === undefined || disposed) return;
    const style = create.call(document, "style");
    style.setAttribute("data-toyart-fonts", family);
    style.textContent = css;
    head.append(style as never);
    inserted.push(style);
    for (const file of files) {
      if (file.family !== family || !file.preload) continue;
      const link = create.call(document, "link");
      link.setAttribute("rel", "preload");
      link.setAttribute("as", "font");
      link.setAttribute("type", "font/woff2");
      link.setAttribute("crossorigin", "");
      link.setAttribute("href", file.url);
      head.append(link as never);
      inserted.push(link);
    }
  };

  /** Lists the family's preload files as failed and logs TAE2026 (its catalog loads on demand). */
  const markFailed = async (
    family: string,
    role: FontRole,
    files: readonly FontFaceFile[],
    reason: string,
  ) => {
    const fresh = files.filter((file) =>
      file.family === family && file.preload && !reported.has(file.url)
    );
    if (fresh.length === 0) return;
    for (const file of fresh) {
      reported.add(file.url);
      failed.push(file.url);
    }
    const { uiAssetErrors } = await import("../ui_asset_errors.ts");
    for (const file of fresh) {
      getLogger("ui").warn(uiAssetErrors.fontFileFailed({ file: file.url, role, reason }));
    }
  };

  const loadFamily = (role: FontRole, filesFor: () => Promise<readonly FontFaceFile[]>) => {
    const family = FONT_FAMILIES[role];
    const existing = families.get(family);
    if (existing !== undefined) return existing;
    pending += 1;
    const loading = (async () => {
      const [files, { fontFacesCss }] = await Promise.all([filesFor(), importFaces()]);
      insert(family, files, fontFacesCss(files, [family]));
      const set = document?.fonts;
      if (set === undefined) return;
      try {
        const faces = await set.load(`16px "${family}"`, LATIN_SAMPLE);
        if (faces.some((face) => face.status === "error")) {
          await markFailed(family, role, files, "the font face reported an error");
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        await markFailed(family, role, files, reason);
      }
    })().catch((error) => {
      getLogger("ui").warn(`fonts: ${family} could not load: ${String(error)}`);
    }).finally(settleOne);
    families.set(family, loading);
    return loading;
  };

  const fonts: UiFonts = {
    async load(roles) {
      const loads = roles.map((role) =>
        loadFamily(
          role,
          STUDIO_ROLES.includes(role) ? studioFiles : importPlayerFiles,
        )
      );
      await Promise.all(loads);
    },
    check(role) {
      const set = document?.fonts;
      const family = FONT_FAMILIES[role];
      if (set === undefined || !families.has(family)) return false;
      return set.check(`16px "${family}"`, LATIN_SAMPLE);
    },
    get failed() {
      return failed;
    },
  };

  const queue: WorkQueue = {
    name: "fonts",
    pending: () => pending,
    completed: () => completed,
    whenIdle: () =>
      pending === 0 ? Promise.resolve() : new Promise<void>((resolve) => idleWaiters.push(resolve)),
  };

  return {
    fonts,
    queue,
    write() {
      if (readableRequested || !deps.readableFont()) return;
      readableRequested = true;
      void fonts.load(["readable"]);
    },
    dispose() {
      // The host page outlives the Game: a Game created after this one inserts its own set.
      disposed = true;
      for (const element of inserted.splice(0)) element.remove?.();
    },
  };
}
