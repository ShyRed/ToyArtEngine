/**
 * The editor against the DevHost (M08 §21.1, §21.3; shard `editor`): a temp copy of the sandbox
 * Content Folder, the sandbox Vite dev server watching it and the DevHost in Development (files
 * mode) proxying it, as in `server.e2e.ts` (`server_harness.ts`). On the copied Level
 * `level.assets-demo`, signed in as a guest (Development: every Account may edit the Project):
 *
 * 1. Box-select the two crates, drag the Move gizmo 2 m along X (snapped), Ctrl+S; reload: the
 *    crates are 2 m further by Stable ID, and the Level file in the copy says so.
 * 2. Change the Level file on disk behind the editor, then save an edit: the conflict dialog opens
 *    with the diff; Overwrite saves ours.
 * 3. New Level: the dialog creates `level.e2e-new`, saved as `levels/e2e-new.level.json`.
 * 4. Upload a small PNG by dropping it on the assets panel: it appears in the panel, and after a
 *    reload it is still there (the uploads manifest, §14.2).
 *
 * A second case (M17 §11, §17.1): server A saves `level.e2e-server` with the crate moved, and its
 * Project is exported through `GET /api/admin/projects/{id}/export` (an Admin API Key); a second
 * DevHost on a fresh copy imports the archive through `POST /api/admin/projects/{id}/import`; the
 * document list and the Level text match server A's, and the imported Level opens in the editor
 * with the crate where server A saved it.
 *
 * Needs the .NET SDK (`global.json`) besides Playwright's Chromium.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Browser, Page } from "playwright";
import { findFreePort } from "../../../tools/server/smoke_checks.ts";
import { encodePng } from "../../../tools/visual/png_encode.ts";
import { EXPECTED_CONSOLE_ERROR, waitUntilReady } from "./assets_page.ts";
import {
  boxSelect,
  describeBoxSelect,
  EDITOR_ROOT,
  editorState,
  enclosingRect,
  frameSelection,
  openEditor,
  positionOf,
  pressShortcut,
  runCommand,
  select,
} from "./editor_page.ts";
import { type NetTrace, traceNet } from "./net_trace.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import {
  createTempRoots,
  type DevHost,
  guestToken,
  SANDBOX_PROJECT_ID,
  saveLevelThroughApi,
  SERVER_LEVEL_ID,
  serverLevel,
  startDevHost,
  startVite,
} from "./server_harness.ts";

const VIEWPORT = { width: 1280, height: 720 } as const;
const LEVEL_ID = "level.assets-demo";
const QUERY = `level=${LEVEL_ID}&quality=low&renderer=webgl2&automation=1&debug=1`;
const CRATES = ["crate-1", "crate-2"] as const;
const MOVE_M = 2;
const NEW_LEVEL = "e2e-new";
const UPLOAD_NAME = "e2e-dot.png";
/** Realtime traces of every page this test opens, printed when it fails. */
const traces: NetTrace[] = [];

/** Opens the sandbox through the DevHost and waits until ready; console errors are collected. */
async function openPage(browser: Browser, host: DevHost, expectConflict = false) {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const page = await context.newPage();
  traces.push(traceNet(page, `page ${traces.length + 1}`));
  page.setDefaultTimeout(120_000);
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    // The Level's missing pedestal Asset is intended; so is the conflict of step 2 (TAE9602, and
    // the browser's own log line of the 409 answer to the stale save), only where it is expected.
    if (
      m.type() === "error" && !EXPECTED_CONSOLE_ERROR.test(m.text()) &&
      !(expectConflict &&
        (m.text().includes("TAE9602") || m.text().includes("status of 409 (Conflict)")))
    ) {
      consoleErrors.push(m.text());
    }
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  await page.goto(`${host.origin}/?${QUERY}`);
  await waitUntilReady(page, consoleErrors);
  return { context, page, consoleErrors };
}

/** Reloads and waits until ready again. */
async function reload(page: Page, consoleErrors: string[]): Promise<void> {
  await page.reload();
  await waitUntilReady(page, consoleErrors);
}

/** Waits until the editor reports no unsaved edits (a save finished). */
async function waitForSaved(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    // deno-lint-ignore no-window
    window.__toyart!.editor.state().dirty === false
  );
}

/**
 * Drags the `move-x` handle in small steps until the leading crate moved exactly `meters` (the
 * snapped value), then releases: one gesture.
 */
async function dragMoveX(page: Page, uid: string, meters: number): Promise<void> {
  const start = (await positionOf(page, uid))!.x;
  const box = await page.locator('[data-editor-gizmo="move-x"]').first().boundingBox();
  if (box === null) throw new Error("no move-x handle");
  let x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 0; step < 300; step++) {
    x += 3;
    await page.mouse.move(x, y);
    const now = (await positionOf(page, uid))!.x;
    if (Math.abs(now - start - meters) < 1e-6) break;
    if (now - start > meters + 0.5) throw new Error(`overshot: moved ${now - start} m`);
  }
  await page.mouse.up();
  const moved = (await positionOf(page, uid))!.x - start;
  assert(Math.abs(moved - meters) < 1e-6, `the drag moved ${moved} m, not ${meters} m`);
}

/** `transform.position.x` of an entry in a Level file. */
async function fileX(file: string, uid: string): Promise<number | undefined> {
  const level = JSON.parse(await Deno.readTextFile(file)) as {
    entities: { id: string; transform?: { position?: { x?: number } } }[];
  };
  return level.entities.find((entry) => entry.id === uid)?.transform?.position?.x;
}

/** Steps 1 and 2. */
async function moveSaveReloadAndConflict(browser: Browser, host: DevHost, content: string) {
  const levelFile = `${content}/levels/assets-demo.level.json`;
  const { context, page, consoleErrors } = await openPage(browser, host, true);
  try {
    await page.evaluate(() =>
      // deno-lint-ignore no-window
      window.__toyart!.netAuth("guest")
    );
    await openEditor(page);
    const before = await Promise.all(CRATES.map((uid) => positionOf(page, uid)));

    // 1. Box select, snapped 2 m move, save, reload.
    // Frame both crates (the docks may cover them in the first view), then select by box.
    await select(page, CRATES);
    await frameSelection(page);
    await select(page, []);
    const rect = await enclosingRect(page, CRATES);
    await boxSelect(page, rect.from, rect.to);
    const selected = (await editorState(page)).selection;
    if (!CRATES.every((uid) => selected.includes(uid))) {
      // Seen on CI only (an empty Selection, before and after M21's backlog change): the failure
      // says what the press met.
      const report = await describeBoxSelect(page, rect, CRATES);
      throw new Error(`the box select chose [${selected.join(", ")}]: ${report}`);
    }
    // Move exactly the two crates; the last one is the primary (the gizmo pivot), and crate-1 sits
    // on the 0.25 m snapping grid, so a snapped drag moves both by exactly 2 m.
    await select(page, [CRATES[1], CRATES[0]]);
    await pressShortcut(page, "KeyW");
    await frameSelection(page);
    await dragMoveX(page, CRATES[0], MOVE_M);
    assertEquals((await editorState(page)).dirty, true);
    await pressShortcut(page, "Control+KeyS");
    await waitForSaved(page);
    for (const [index, uid] of CRATES.entries()) {
      assertEquals(await fileX(levelFile, uid), before[index]!.x + MOVE_M, `${uid} in the file`);
    }
    await reload(page, consoleErrors);
    for (const [index, uid] of CRATES.entries()) {
      assertEquals((await positionOf(page, uid))?.x, before[index]!.x + MOVE_M, uid);
    }

    // 2. A stale revision opens the conflict dialog; Overwrite saves ours.
    await openEditor(page);
    await select(page, [CRATES[0]]); // on the grid: a snapped 1 m drag is exact
    await pressShortcut(page, "KeyW");
    await frameSelection(page);
    await dragMoveX(page, CRATES[0], 1);
    const theirs = JSON.parse(await Deno.readTextFile(levelFile)) as { doc?: string };
    theirs.doc = "Changed on disk behind the editor (editor_server.e2e.ts).";
    await Deno.writeTextFile(levelFile, JSON.stringify(theirs, null, 2) + "\n");
    await pressShortcut(page, "Control+KeyS");
    const dialog = page.locator('[data-editor-dialog="conflict"]');
    await dialog.waitFor();
    assert((await dialog.innerText()).includes(CRATES[0]), "the diff names the moved crate");
    await dialog.getByRole("button", { name: /overwrite/i }).click();
    await waitForSaved(page);
    assertEquals(await fileX(levelFile, CRATES[0]), before[0]!.x + MOVE_M + 1);
    assertEquals(consoleErrors, []);
  } finally {
    await context.close();
  }
}

/** Steps 3 and 4. */
async function newLevelAndUpload(browser: Browser, host: DevHost, content: string) {
  const { context, page, consoleErrors } = await openPage(browser, host);
  try {
    await page.evaluate(() =>
      // deno-lint-ignore no-window
      window.__toyart!.netAuth("guest")
    );
    await openEditor(page);

    // 3. New Level.
    await runCommand(page, "editor.newLevel");
    const dialog = page.locator('[data-editor-dialog="newLevel"]');
    await dialog.waitFor();
    await dialog.getByRole("textbox").first().fill(NEW_LEVEL);
    await dialog.getByRole("button", { name: /create/i }).click();
    await page.waitForFunction((id) =>
      // deno-lint-ignore no-window
      window.__toyart!.editor.state().level === id, `level.${NEW_LEVEL}`);
    const created = JSON.parse(
      await Deno.readTextFile(`${content}/levels/${NEW_LEVEL}.level.json`),
    ) as { type: string; formatVersion: number; id: string };
    assertEquals([created.type, created.formatVersion, created.id], [
      "level",
      3,
      `level.${NEW_LEVEL}`,
    ]);

    // 4. Upload a PNG by dropping it on the assets panel.
    const png = await encodePng({ width: 2, height: 2, rgba: new Uint8Array(16).fill(200) });
    // The bottom dock (assets, problems) starts collapsed: expand it, as a user would.
    const expand = page.getByRole("button", { name: "Expand bottom dock" });
    if (await expand.count() > 0) await expand.click();
    const panel = page.locator('[data-editor-panel="assets"]');
    await panel.waitFor();
    // Every upload POST is counted: one drop must upload once (the panel and the viewport both
    // listen for drops, and the panel is inside the viewport's container).
    const uploadPosts = { sent: 0, settled: 0 };
    const isUpload = (request: { method(): string; url(): string }) =>
      request.method() === "POST" && /\/api\/projects\/[^/]+\/assets$/.test(request.url());
    page.on("request", (request) => {
      if (isUpload(request)) uploadPosts.sent++;
    });
    page.on("requestfinished", (request) => {
      if (isUpload(request)) uploadPosts.settled++;
    });
    page.on("requestfailed", (request) => {
      if (isUpload(request)) uploadPosts.settled++;
    });
    // Dropped on the panel's own section, so the event bubbles through the panel's drop handler.
    await panel.locator('section[aria-label="Assets"]').evaluate((element, [name, bytes]) => {
      const file = new File([new Uint8Array(bytes as number[])], name as string, {
        type: "image/png",
      });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      for (const type of ["dragenter", "dragover", "drop"]) {
        element.dispatchEvent(
          new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }),
        );
      }
    }, [UPLOAD_NAME, [...png]] as const);
    const uploaded = panel.getByText(/e2e-dot/);
    await uploaded.first().waitFor();
    // Wait for every upload answer, so a second (rejected) upload would have toasted by now.
    while (uploadPosts.settled < uploadPosts.sent) await page.waitForTimeout(50);
    await page.waitForTimeout(200);
    assertEquals(uploadPosts.sent, 1);
    assertEquals(await page.getByText(/Upload failed/).count(), 0);
    await reload(page, consoleErrors);
    await openEditor(page);
    await page.locator('[data-editor-panel="assets"]').getByText(/e2e-dot/).first().waitFor();
    assertEquals(await page.locator(EDITOR_ROOT).count(), 1);
    assertEquals(consoleErrors, []);
  } finally {
    await context.close();
  }
}

Deno.test({
  name:
    "M08: the editor saves through the DevHost: move, save, reload, conflict, New Level, upload",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const roots = await createTempRoots();
    const vitePort = findFreePort();
    const vite = await startVite(roots.content, vitePort);
    let host: DevHost | null = null;
    let browser: Browser | null = null;
    try {
      // The engine's default CSP: `level.assets-demo` has KTX2 textures, and a transcoder that
      // generated code at run time would fail the console-error check (render's vendored build).
      host = await startDevHost(roots, `http://localhost:${vitePort}`);
      browser = await launchSwiftShader();
      await moveSaveReloadAndConflict(browser, host, roots.content);
      await newLevelAndUpload(browser, host, roots.content);
    } catch (error) {
      const reason = error instanceof Error ? error.stack ?? error.message : String(error);
      const trace = traces.map((entry) => entry.summary()).join("\n");
      throw new Error(`${reason}\n${trace}\n--- DevHost output ---\n${host?.log.join("") ?? ""}`);
    } finally {
      await browser?.close();
      await host?.stop();
      await vite.close();
      await roots.remove();
    }
  },
});

/** A test-only Admin API Key for the archive case (M17 §7.1: at least 32 characters). */
const ADMIN_KEY = "e2e-admin-key-0123456789abcdefghijklmnop";
/** Configuration that gives both DevHosts of the archive case the test Admin API Key. */
const ADMIN_KEY_ENV = {
  TOYART__ADMIN__APIKEYS__0__NAME: "e2e",
  TOYART__ADMIN__APIKEYS__0__KEY: ADMIN_KEY,
} as const;
/** Where server A saves `crate-a` before the export. */
const EXPORTED_CRATE_X = 3;

/** `GET` on a Project route with a bearer token; throws unless 200. */
async function getProjectText(origin: string, token: string, path: string): Promise<string> {
  const response = await fetch(`${origin}/api/projects/${SANDBOX_PROJECT_ID}/${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const text = await response.text();
  if (response.status !== 200) throw new Error(`GET ${path} answered ${response.status}: ${text}`);
  return text;
}

/** The ids and types of the Project's documents, sorted (revisions differ between servers). */
async function documentList(origin: string, token: string): Promise<string[]> {
  const list = JSON.parse(await getProjectText(origin, token, "documents")) as {
    documents: { id: string; type: string }[];
  };
  return list.documents.map((entry) => `${entry.id} (${entry.type})`).sort();
}

/** Server A: saves the moved crate, then exports the Project; returns the archive and what A serves. */
async function exportFromServerA(host: DevHost) {
  const token = await guestToken(host.origin);
  await saveLevelThroughApi(host.origin, token, serverLevel(EXPORTED_CRATE_X));
  const response = await fetch(`${host.origin}/api/admin/projects/${SANDBOX_PROJECT_ID}/export`, {
    headers: { "x-toyart-admin-key": ADMIN_KEY },
  });
  if (response.status !== 200) {
    throw new Error(`export answered ${response.status}: ${await response.text()}`);
  }
  return {
    archive: new Uint8Array(await response.arrayBuffer()),
    documents: await documentList(host.origin, token),
    levelText: await getProjectText(host.origin, token, `documents/${SERVER_LEVEL_ID}`),
  };
}

/** Server B: imports the archive (merge); returns the import result. */
async function importIntoServerB(host: DevHost, archive: Uint8Array<ArrayBuffer>) {
  const response = await fetch(
    `${host.origin}/api/admin/projects/${SANDBOX_PROJECT_ID}/import?mode=merge`,
    {
      method: "POST",
      headers: { "x-toyart-admin-key": ADMIN_KEY, "content-type": "application/zip" },
      body: archive,
    },
  );
  const text = await response.text();
  if (response.status !== 200) throw new Error(`import answered ${response.status}: ${text}`);
  return JSON.parse(text) as {
    documents: { created: number; updated: number; deleted: number; unchanged: number };
  };
}

/** Opens the imported Level in the editor on server B: the crate is where server A saved it. */
async function openImportedLevel(browser: Browser, host: DevHost): Promise<void> {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const page = await context.newPage();
  traces.push(traceNet(page, `page ${traces.length + 1}`));
  page.setDefaultTimeout(120_000);
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !EXPECTED_CONSOLE_ERROR.test(m.text())) {
      consoleErrors.push(m.text());
    }
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  try {
    await page.goto(
      `${host.origin}/?level=${SERVER_LEVEL_ID}&quality=low&renderer=webgl2&automation=1&debug=1`,
    );
    await waitUntilReady(page, consoleErrors);
    await page.evaluate(() =>
      // deno-lint-ignore no-window
      window.__toyart!.netAuth("guest")
    );
    await openEditor(page);
    assertEquals((await editorState(page)).level, SERVER_LEVEL_ID);
    assertEquals((await positionOf(page, "crate-a"))?.x, EXPORTED_CRATE_X);
    assertEquals(consoleErrors, []);
  } finally {
    await context.close();
  }
}

Deno.test({
  name: "M17: a Project exported from one DevHost and imported into another opens in the editor",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const rootsA = await createTempRoots();
    const rootsB = await createTempRoots();
    const vitePort = findFreePort();
    // Vite serves server B's copy; server A only answers HTTP API calls and never proxies it.
    const vite = await startVite(rootsB.content, vitePort);
    const viteUrl = `http://localhost:${vitePort}`;
    let hostA: DevHost | null = null;
    let hostB: DevHost | null = null;
    let browser: Browser | null = null;
    try {
      // One DevHost at a time: both run `dotnet run` on the same project.
      hostA = await startDevHost(rootsA, viteUrl, ADMIN_KEY_ENV);
      const exported = await exportFromServerA(hostA);
      await hostA.stop();

      hostB = await startDevHost(rootsB, viteUrl, ADMIN_KEY_ENV);
      const result = await importIntoServerB(hostB, exported.archive);
      assertEquals(result.documents.updated, 1, "only the moved Level differs");
      assertEquals(result.documents.created, 0);
      assertEquals(result.documents.deleted, 0);
      const token = await guestToken(hostB.origin);
      assertEquals(await documentList(hostB.origin, token), exported.documents);
      assertEquals(
        await getProjectText(hostB.origin, token, `documents/${SERVER_LEVEL_ID}`),
        exported.levelText,
      );
      assertEquals(
        await Deno.readTextFile(rootsB.levelFile),
        await Deno.readTextFile(rootsA.levelFile),
      );

      browser = await launchSwiftShader();
      await openImportedLevel(browser, hostB);
    } catch (error) {
      const reason = error instanceof Error ? error.stack ?? error.message : String(error);
      const trace = traces.map((entry) => entry.summary()).join("\n");
      const logA = hostA?.log.join("") ?? "";
      const logB = hostB?.log.join("") ?? "";
      throw new Error(
        `${reason}\n${trace}\n--- DevHost A ---\n${logA}\n--- DevHost B ---\n${logB}`,
      );
    } finally {
      await browser?.close();
      await hostA?.stop();
      await hostB?.stop();
      await vite.close();
      await rootsA.remove();
      await rootsB.remove();
    }
  },
});
