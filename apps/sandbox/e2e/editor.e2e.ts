/**
 * The in-game editor in the automation build (M08 §21.1, §21.3; shard `editor`), served by
 * `vite preview` like the other preview tests, on the sandbox Level `level.assets-demo`:
 *
 * 1. Before F1 no editor chunk was requested; F1 loads a new JS chunk, mounts
 *    `[data-toyart-editor]` and enters Edit Mode, where Ticks are held (E2).
 * 2. F1 starts a Test Run (Ticks run, the World changes); F1 again stops it and the Edit State's
 *    dump equals the one taken before (E4).
 * 3. Selection through the hooks and through a hierarchy row.
 * 4. A Move gizmo drag is one undo step; Ctrl+Z restores the position, Ctrl+Shift+Z redoes it (E5).
 * 5. The inspector renders a section for every Component of every selectable Entity, with field
 *    rows for every Component that has fields; every other authored built-in Component is added
 *    to one Entity through Add Component, inspected the same way and removed.
 * 6. Ctrl+K opens the command palette; Escape closes it.
 * 7. The hierarchy lists every Entity with a Stable ID.
 * 8. Without a Game server, Save reports TAE9606 (E9).
 * 9. The workspace (M22 §7.2, `editor_workspace_step.ts`): a tab dragged to another dock survives a
 *    reload, each layout keeps its own arrangement, and reset restores the layout.
 *
 * No console errors besides the Level's intended missing-Asset errors.
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import type { Page } from "playwright";
import { EXPECTED_CONSOLE_ERROR, waitUntilReady } from "./assets_page.ts";
import { baseUrl } from "./hello_scenario.ts";
import { launchDomBrowser, renderFrames } from "./sandbox_page.ts";
import { checkWorkspaceStep } from "./editor_workspace_step.ts";
import {
  dragGizmo,
  EDITOR_ROOT,
  editorState,
  editorSummary,
  frameSelection,
  inspectorRows,
  openEditor,
  positionOf,
  pressShortcut,
  runCommand,
  select,
  waitForMode,
} from "./editor_page.ts";

const QUERY = "level=level.assets-demo&quality=low&renderer=webgl2&automation=1&debug=1";
const VIEWPORT = { width: 960, height: 540 } as const;

/** The Edit State's dump without `tick` and `purpose` (what equalWorldDumps ignores). */
function comparableDump(page: Page): Promise<string> {
  return page.evaluate(() => {
    // deno-lint-ignore no-window
    const dump = structuredClone(window.__toyart!.editor.dump()) as Record<string, unknown>;
    delete dump.tick;
    delete dump.purpose;
    return JSON.stringify(dump);
  });
}

/** The Tick counter. */
function tick(page: Page): Promise<number> {
  // deno-lint-ignore no-window
  return page.evaluate(() => window.__toyart!.state().tick);
}

/** Stable IDs of every Entity in the Edit State (from the hooks' dump). */
function stableIds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    // deno-lint-ignore no-window
    const dump = window.__toyart!.editor.dump() as {
      entities: readonly { readonly uid?: string; readonly id?: string }[];
    };
    return dump.entities.map((entry) => entry.uid ?? entry.id ?? "").filter((id) => id !== "");
  });
}

Deno.test({
  name: "M08: F1 loads the editor chunk, holds Ticks, Test Runs restore, gizmo, undo, inspector",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await launchDomBrowser();
    try {
      const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
      page.setDefaultTimeout(120_000);
      const consoleErrors: string[] = [];
      page.on("console", (m) => {
        // The Level's missing pedestal Asset and step 8's TAE9606 are intended.
        if (
          m.type() === "error" && !EXPECTED_CONSOLE_ERROR.test(m.text()) &&
          !m.text().includes("TAE9606")
        ) {
          consoleErrors.push(m.text());
        }
      });
      page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
      const scripts: string[] = [];
      page.on("request", (request) => {
        if (request.url().endsWith(".js")) scripts.push(request.url());
      });
      await page.goto(`${baseUrl}/?${QUERY}`);
      await waitUntilReady(page, consoleErrors);

      // 1. The chunk loads on demand; Edit Mode holds Ticks.
      assertEquals(await editorSummary(page), { available: true, mode: "play", loaded: false });
      assertEquals(await page.locator(EDITOR_ROOT).count(), 0);
      const before = new Set(scripts);
      await openEditor(page);
      const loadedOnF1 = scripts.filter((url) => !before.has(url));
      assert(loadedOnF1.length > 0, "F1 requested a new JS chunk");
      assertEquals(await page.locator(EDITOR_ROOT).count(), 1);
      assertEquals((await editorSummary(page)).loaded, true);
      const heldAt = await tick(page);
      await renderFrames(page, 20);
      assertEquals(await tick(page), heldAt, "no Tick runs in Edit Mode");
      const state = await editorState(page);
      assertEquals([state.mode, state.testRun, state.level], ["edit", false, "level.assets-demo"]);

      // 2. Test Run and exact restore.
      const editDump = await comparableDump(page);
      await page.keyboard.press("F1");
      await waitForMode(page, "play");
      assertEquals((await editorState(page)).testRun, true);
      await page.waitForFunction((t) =>
        // deno-lint-ignore no-window
        window.__toyart!.state().tick > t + 30, heldAt);
      await page.keyboard.press("F1");
      await waitForMode(page, "edit");
      assertEquals(await comparableDump(page), editDump, "stopping restores the Edit State");

      // 3. Selection.
      await select(page, ["crate-1"]);
      assertEquals((await editorState(page)).selection, ["crate-1"]);
      await page.locator('[data-editor-panel="hierarchy"] [data-editor-uid="crate-2"]').click();
      assertEquals((await editorState(page)).selection, ["crate-2"]);

      // 4. Gizmo drag = one undo step; undo and redo are exact.
      await select(page, ["crate-1"]);
      await pressShortcut(page, "KeyW");
      await frameSelection(page); // the docks may cover where the Edit State's view shows it
      assertEquals((await editorState(page)).tool, "move");
      const start = await positionOf(page, "crate-1");
      const historyBefore = (await editorState(page)).history.length;
      await dragGizmo(page, "move-x", 80, 0);
      const moved = await positionOf(page, "crate-1");
      assertNotEquals(moved?.x, start?.x, "the drag moved the crate");
      const afterDrag = await editorState(page);
      assertEquals(afterDrag.history.length, historyBefore + 1, "one drag, one undo step");
      assertEquals([afterDrag.dirty, afterDrag.canUndo], [true, true]);
      await pressShortcut(page, "Control+KeyZ");
      assertEquals(await positionOf(page, "crate-1"), start);
      assertEquals((await editorState(page)).canRedo, true);
      await pressShortcut(page, "Control+Shift+KeyZ");
      assertEquals(await positionOf(page, "crate-1"), moved);

      // 5. The inspector renders every Component without custom code.
      const fieldsOf = await page.evaluate(() => {
        // deno-lint-ignore no-window
        const registry = window.__toyart!.registry() as {
          components: readonly {
            name: string;
            authored?: boolean;
            fields?: Record<string, unknown>;
          }[];
        };
        return Object.fromEntries(
          // Runtime-derived Components (prefabInstance, characterState) are not edited (§10.1).
          registry.components
            .filter((c) => c.authored !== false)
            .map((c) => [c.name, Object.keys(c.fields ?? {}).length]),
        );
      });
      const uids = await stableIds(page);
      const seen = new Set<string>();
      for (const uid of uids) {
        await select(page, [uid]);
        const entity = await page.evaluate((id) =>
          // deno-lint-ignore no-window
          window.__toyart!.inspect(id), uid) as Record<string, unknown> | null;
        for (const component of Object.keys(entity ?? {})) {
          if (component === "id" || component === "uid" || !(component in fieldsOf)) continue;
          const section = page.locator(`[data-editor-component="${component}"]`);
          assert(await section.count() > 0, `${uid}: the inspector shows ${component}`);
          if (fieldsOf[component] > 0) {
            assert(await inspectorRows(page, component) > 0, `${uid}: ${component} has rows`);
          }
          seen.add(component);
        }
      }
      assert(seen.has("transform") && seen.has("mesh"), `inspected ${[...seen].join(", ")}`);
      // Every other authored built-in is added to one crate through Add Component, inspected and
      // removed again, so each Component's widgets render in a browser at least once (§21.1).
      const host = "crate-2";
      await select(page, [host]);
      for (const component of Object.keys(fieldsOf)) {
        if (seen.has(component) || component === "uid") continue;
        const inspector = page.locator('[data-editor-panel="inspector"]');
        await inspector.locator('[data-editor-action="editor.addComponent"]').dispatchEvent(
          "click",
        );
        await inspector.locator(`[data-editor-action="editor.addComponent.${component}"]`)
          .dispatchEvent("click");
        const section = page.locator(`[data-editor-component="${component}"]`);
        await section.waitFor();
        if (fieldsOf[component] > 0) {
          assert(await inspectorRows(page, component) > 0, `added ${component} has rows`);
        }
        seen.add(component);
        await section.locator(`[data-editor-action="editor.removeComponent.${component}"]`)
          .dispatchEvent("click");
        await section.waitFor({ state: "detached" });
      }
      assertEquals([...seen].sort(), Object.keys(fieldsOf).filter((name) => name !== "uid").sort());

      // 6. The command palette.
      await pressShortcut(page, "Control+KeyK");
      const palette = page.locator('[data-editor-dialog="palette"]');
      await palette.waitFor();
      await page.keyboard.type("undo");
      await page.keyboard.press("Escape");
      await palette.waitFor({ state: "detached" });

      // 7. The hierarchy lists every Entity with a Stable ID (Prefab instances start collapsed and
      // the list is virtualised, so each one is found through the search, which expands matches).
      const hierarchy = page.locator('[data-editor-panel="hierarchy"]');
      const search = hierarchy.getByRole("searchbox");
      for (const uid of uids) {
        await search.fill(uid);
        assertEquals(
          await hierarchy.locator(`[data-editor-uid="${uid}"]`).count(),
          1,
          `the hierarchy lists ${uid}`,
        );
      }
      await search.fill("");

      // 8. No Game server: Save is disabled with TAE9606.
      await runCommand(page, "editor.save").catch(() => {});
      const codes = await page.evaluate(() =>
        // deno-lint-ignore no-window
        window.__toyart!.errors().map((entry) => entry.code)
      );
      const shown = await page.locator(EDITOR_ROOT).innerText();
      assert(
        codes.includes("TAE9606") || shown.includes("TAE9606"),
        `TAE9606 reported (codes: ${codes.join(", ")})`,
      );

      // 9. The docking workspace persists, switches and resets.
      await checkWorkspaceStep(page, async () => {
        await page.reload();
        await waitUntilReady(page, consoleErrors);
        await openEditor(page);
      });

      assertEquals(consoleErrors, []);
    } finally {
      await browser.close();
    }
  },
});
