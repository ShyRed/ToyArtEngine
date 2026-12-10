/**
 * The browser side of `deno task art:sheet` (M21 contract §17.3): launch the browser of the run,
 * then capture each subject of `tools/art/art_sheet_subjects.ts` at 960 × 540 in one browser
 * context, reusing one page per subject across its Qualities (`__toyart.setQuality`):
 *
 * - sandbox Levels (Look Targets, the Toy Figure crowd) with frozen render time and the demo's
 *   Levels: `__toyart.capturePixels` once the page settles, with the load report;
 * - the default Screens (title, pause, settings) of the examples app's `default-screens` example,
 *   the dialogue box and the HUD sample of the sandbox (`__toyart.ui.openScreen`, M22 §21.1) and
 *   the editor shell (F1 on `lookVillage`): page screenshots (they are HTML over the canvas);
 * - `--url` pages: page screenshots after the page is ready and settled (or, without automation,
 *   once its network is idle).
 *
 * Every cell of a page with automation is captured on a settled page (M24 §3.5): a Level cell
 * right after its Quality switch settled (`__toyart.settle()`, every Work Queue idle), inside
 * `measureUnchanged`; a screenshot cell inside `measureSettled`, which settles first. Work pending
 * or landing during the capture fails the subject with TAE9052.
 *
 * Console errors and page errors fail the subject with TAE9724 naming it. Not a test file.
 *
 * @module
 */

import { type Browser, type BrowserContext, chromium, type Page } from "playwright";
import type { UiCaseScreen } from "@toyart/engine"; // also the Window.__toyart declaration
import { toolchainErrors } from "../../../tools/toolchain/toolchain_errors.ts";
import { decodePng } from "../../../tools/visual/png_decode.ts";
import { base64ToBytes, type RgbaImage } from "../../../tools/visual/rgba_image.ts";
import type { ArtSubject } from "../../../tools/art/art_sheet_subjects.ts";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { openEditor } from "./editor_page.ts";
import { LOOK_FROZEN_TIME_S, LOOK_READY_TIMEOUT_MS } from "./look_checks.ts";
import { measureSettled, measureUnchanged, settlePage } from "./settle_page.ts";

/** Size of every cell capture and of every page, px (§17.3). */
export const SHEET_CAPTURE = { width: 960, height: 540 } as const;
/** How long a page may take to become ready (SwiftShader compiles shaders on the CPU), ms. */
const READY_TIMEOUT_MS = 120_000;
/** How long a page may take to settle: a cold Look Target open at `high` (minutes on the CPU). */
const SETTLE_TIMEOUT_MS = LOOK_READY_TIMEOUT_MS;

/** Settles the page (TAE9051 naming the pending Work Queues when it does not). */
function settleSheetPage(page: Page): Promise<unknown> {
  return settlePage(page, { timeoutMs: SETTLE_TIMEOUT_MS });
}

/** The browser of a sheet and the backend its pages ask for. */
export interface SheetBrowser {
  readonly browser: Browser;
  readonly context: BrowserContext;
  readonly renderer: "webgpu" | "webgl2";
}

/** Where the three served apps answer. */
export interface SheetOrigins {
  readonly sandbox: string;
  readonly demo: string;
  readonly examples: string;
}

/** One captured cell. */
export interface CapturedCell {
  readonly subject: string;
  /** The Quality, or the subject kind for one-cell subjects ("screen", "editor"). */
  readonly quality: string;
  readonly image: RgbaImage;
  readonly backend: string;
  readonly adapter: string;
  readonly capturedAt: string;
  /** `__toyart.generation.loadReport()` of the page's Level, when it has one. */
  readonly loadReport: unknown;
}

/**
 * Launches the sheet's browser: `webgpu` is headed Chrome on a real GPU (`TOYART_E2E_CHANNEL`,
 * default `chrome`); `webgl2` is headless SwiftShader; `auto` tries `webgpu` and falls back to
 * `webgl2` when the browser cannot start or finds no GPU adapter.
 */
export async function launchSheetBrowser(
  renderer: "auto" | "webgpu" | "webgl2",
): Promise<SheetBrowser> {
  if (renderer !== "webgl2") {
    try {
      const browser = await chromium.launch({
        channel: Deno.env.get("TOYART_E2E_CHANNEL") ?? "chrome",
        headless: false,
        args: ["--enable-unsafe-webgpu"],
      });
      const context = await browser.newContext({ viewport: SHEET_CAPTURE, deviceScaleFactor: 1 });
      if (renderer === "webgpu" || await hasGpuAdapter(context)) {
        return { browser, context, renderer: "webgpu" };
      }
      await browser.close();
    } catch (error) {
      if (renderer === "webgpu") throw error;
    }
  }
  const browser = await chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
  const context = await browser.newContext({ viewport: SHEET_CAPTURE, deviceScaleFactor: 1 });
  return { browser, context, renderer: "webgl2" };
}

/** Whether a blank page of `context` gets a WebGPU adapter. */
async function hasGpuAdapter(context: BrowserContext): Promise<boolean> {
  const page = await context.newPage();
  try {
    return await page.evaluate(async () => {
      const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
      return gpu !== undefined && (await gpu.requestAdapter()) !== null;
    });
  } finally {
    await page.close();
  }
}

/** A page of the sheet's context that records console and page errors. */
async function newSheetPage(sheet: SheetBrowser): Promise<{ page: Page; errors: string[] }> {
  const page = await sheet.context.newPage();
  page.setDefaultTimeout(READY_TIMEOUT_MS);
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  return { page, errors };
}

/** Opens `url` and waits until `__toyart` is ready and the page settled. */
async function openAutomation(page: Page, url: string): Promise<void> {
  await page.goto(url);
  // deno-lint-ignore no-window
  await page.waitForFunction(() => window.__toyart?.state().ready === true);
  await settleSheetPage(page);
}

/**
 * The page's capture at the sheet size, with its render info and load report. The page settled
 * after its last change ({@link switchQuality}), so the capture does not settle again.
 */
async function captureCanvas(page: Page, subject: string, quality: string): Promise<CapturedCell> {
  const label = `art sheet ${subject} ${quality}`;
  const raw = await measureUnchanged(page, label, () =>
    page.evaluate(async (size) => {
      // deno-lint-ignore no-window
      const t = window.__toyart!;
      const pixels = await t.capturePixels({ ...size, deterministic: true });
      const info = t.renderInfo();
      return {
        pixels,
        backend: info.backend,
        adapter: info.adapter,
        loadReport: t.generation.loadReport(),
      };
    }, SHEET_CAPTURE));
  return {
    subject,
    quality,
    image: {
      width: raw.pixels.width,
      height: raw.pixels.height,
      rgba: base64ToBytes(raw.pixels.rgba),
    },
    backend: raw.backend,
    adapter: raw.adapter,
    capturedAt: new Date().toISOString(),
    loadReport: raw.loadReport,
  };
}

/** A page screenshot as a cell (DOM included). */
async function screenshotCell(
  page: Page,
  subject: string,
  quality: string,
  renderer: string,
): Promise<CapturedCell> {
  const png = await page.screenshot({ type: "png" });
  return {
    subject,
    quality,
    image: await decodePng(new Uint8Array(png)),
    backend: renderer,
    adapter: "unknown",
    capturedAt: new Date().toISOString(),
    loadReport: null,
  };
}

/** How long a screenshot waits for the page's CSS transitions to finish, ms. */
const DOM_ANIMATIONS_TIMEOUT_MS = 5_000;

/**
 * {@link screenshotCell} of a page with automation, inside `measureSettled`, once its DOM has no
 * running CSS animation or transition (a Screen sliding in); an endless one is waited for at most
 * {@link DOM_ANIMATIONS_TIMEOUT_MS}.
 */
async function settledScreenshotCell(
  page: Page,
  subject: string,
  quality: string,
  renderer: string,
): Promise<CapturedCell> {
  await page.waitForFunction(
    () => document.getAnimations().every((animation) => animation.playState !== "running"),
    undefined,
    { timeout: DOM_ANIMATIONS_TIMEOUT_MS },
  ).catch(() => {});
  return await measureSettled(
    page,
    `art sheet ${subject} ${quality}`,
    () => screenshotCell(page, subject, quality, renderer),
  );
}

/** Switches the page's Quality and waits until the page settles again. */
async function switchQuality(page: Page, quality: string): Promise<void> {
  await page.evaluate(async (q) => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    if (t.renderInfo().quality !== q) await t.setQuality(q as never);
  }, quality);
  await settleSheetPage(page);
}

/** The cells of a Level subject: one page, every Quality in turn. */
async function captureLevel(
  sheet: SheetBrowser,
  origins: SheetOrigins,
  subject: Extract<ArtSubject, { kind: "sandboxLevel" | "demoLevel" }>,
  qualities: readonly string[],
  page: Page,
): Promise<CapturedCell[]> {
  const params = new URLSearchParams({
    quality: qualities[0],
    renderer: sheet.renderer,
    automation: "1",
    ui: "0",
    seed: "1",
    frozen: String(LOOK_FROZEN_TIME_S),
  });
  if (subject.kind === "sandboxLevel") {
    params.set("level", subject.level);
    await openAutomation(page, `${origins.sandbox}/?${params}`);
  } else {
    await openAutomation(page, `${origins.demo}/?${params}`);
    // deno-lint-ignore no-window
    await page.evaluate((level) => window.__toyart!.loadLevel(level), subject.level);
    await settleSheetPage(page);
  }
  const cells: CapturedCell[] = [];
  for (const quality of qualities) {
    await switchQuality(page, quality);
    cells.push(await captureCanvas(page, subject.subject, quality));
  }
  return cells;
}

/** The title, pause and settings Screens of the examples app's default-screens example. */
async function captureScreens(
  sheet: SheetBrowser,
  origins: SheetOrigins,
  page: Page,
): Promise<CapturedCell[]> {
  const params = new URLSearchParams({
    example: "default-screens",
    renderer: sheet.renderer,
    automation: "1",
  });
  await page.goto(`${origins.examples}/?${params}`);
  // deno-lint-ignore no-window
  await page.waitForFunction(() => window.__toyart?.state().ready === true);
  const button = (name: RegExp) => page.getByRole("button", { name }).first();
  await button(/play/i).waitFor();
  const title = await settledScreenshotCell(page, "title", "screen", sheet.renderer);
  await button(/play/i).click();
  await page.locator("canvas").first().focus().catch(() => {});
  await page.keyboard.press("Escape");
  await button(/settings/i).waitFor();
  const pause = await settledScreenshotCell(page, "pause", "screen", sheet.renderer);
  await button(/settings/i).click();
  const settings = await settledScreenshotCell(page, "settings", "screen", sheet.renderer);
  return [title, pause, settings];
}

/** A sandbox UI state (the sheet asks for `dialogue` and `hud`) over the hello Level. */
async function captureSandboxScreen(
  sheet: SheetBrowser,
  origins: SheetOrigins,
  screen: UiCaseScreen,
  page: Page,
): Promise<CapturedCell[]> {
  const params = new URLSearchParams({
    level: "hello",
    quality: "high",
    renderer: sheet.renderer,
    automation: "1",
    ui: "1",
    frozen: String(LOOK_FROZEN_TIME_S),
  });
  await openAutomation(page, `${origins.sandbox}/?${params}`);
  // deno-lint-ignore no-window
  await page.evaluate((name) => window.__toyart!.ui.openScreen(name), screen);
  return [await settledScreenshotCell(page, screen, "screen", sheet.renderer)];
}

/** The editor shell: F1 on the subject's Level. */
async function captureEditor(
  sheet: SheetBrowser,
  origins: SheetOrigins,
  subject: Extract<ArtSubject, { kind: "editor" }>,
  page: Page,
): Promise<CapturedCell[]> {
  const params = new URLSearchParams({
    level: subject.level,
    quality: "high",
    renderer: sheet.renderer,
    automation: "1",
    frozen: String(LOOK_FROZEN_TIME_S),
  });
  await openAutomation(page, `${origins.sandbox}/?${params}`);
  await openEditor(page);
  return [await settledScreenshotCell(page, "editor", "editor", sheet.renderer)];
}

/** A `--url` page at each Quality (screenshots; `__toyart` is used when the page has it). */
async function captureUrl(
  sheet: SheetBrowser,
  subject: Extract<ArtSubject, { kind: "url" }>,
  qualities: readonly string[],
  page: Page,
): Promise<CapturedCell[]> {
  const cells: CapturedCell[] = [];
  for (const quality of qualities) {
    const url = new URL(subject.url);
    url.searchParams.set("quality", quality);
    if (!url.searchParams.has("automation")) url.searchParams.set("automation", "1");
    await page.goto(url.href, { waitUntil: "load" });
    const automated = await page.waitForFunction(
      // deno-lint-ignore no-window
      () => window.__toyart?.state().ready === true,
      undefined,
      { timeout: 30_000 },
    ).then(() => true, () => false);
    if (automated) {
      await settleSheetPage(page);
      cells.push(await settledScreenshotCell(page, subject.subject, quality, sheet.renderer));
    } else {
      // No `__toyart` to settle: wait until the page's network is quiet instead.
      await page.waitForLoadState("networkidle");
      cells.push(await screenshotCell(page, subject.subject, quality, sheet.renderer));
    }
  }
  return cells;
}

/**
 * Captures the cells of one subject (the examples app's three Screens are captured together on the
 * "title" subject; "pause" and "settings" return no cells). Throws TAE9724 naming the subject
 * when a step fails or the page logs an error.
 */
export async function captureSubject(
  sheet: SheetBrowser,
  origins: SheetOrigins,
  subject: ArtSubject,
  qualities: readonly string[],
): Promise<CapturedCell[]> {
  if (
    subject.kind === "screen" && (subject.subject === "pause" || subject.subject === "settings")
  ) {
    return [];
  }
  const { page, errors } = await newSheetPage(sheet);
  let cells: CapturedCell[] = [];
  try {
    if (subject.kind === "sandboxLevel" || subject.kind === "demoLevel") {
      cells = await captureLevel(sheet, origins, subject, qualities, page);
    } else if (subject.kind === "screen" && subject.subject === "title") {
      cells = await captureScreens(sheet, origins, page);
    } else if (subject.kind === "screen") {
      cells = await captureSandboxScreen(sheet, origins, subject.subject, page);
    } else if (subject.kind === "editor") {
      cells = await captureEditor(sheet, origins, subject, page);
    } else {
      cells = await captureUrl(sheet, subject, qualities, page);
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  } finally {
    await page.close();
  }
  if (errors.length > 0) {
    const name = subject.kind === "screen" && subject.subject === "title"
      ? "default Screens"
      : subject.subject;
    throw toolchainErrors.artSheetCaptureFailed({ subject: name, errors });
  }
  return cells;
}
