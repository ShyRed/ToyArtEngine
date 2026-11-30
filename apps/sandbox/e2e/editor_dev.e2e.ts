/**
 * Behavior hot reload with the editor open (M08 §18, §21.1, §21.3; shard `editor`): a temp copy of
 * the sandbox (inside `apps/`, so the workspace still resolves `@toyart/engine`) gets a small
 * Plugin `e2eHot` whose System writes a marker value every Tick; the Vite dev server serves the
 * copy. With an unsaved edit in the Edit State:
 *
 * 1. A Test Run shows the marker 1.
 * 2. The Behavior file changes to write 2: the Project Definition module accepts the update and
 *    the engine replaces the System at a Frame boundary, without a page reload.
 * 3. The next Test Run shows 2, while the edit and the dirty marker are still there.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { EXPECTED_CONSOLE_ERROR, waitUntilReady } from "./assets_page.ts";
import {
  dragGizmo,
  editorState,
  frameSelection,
  openEditor,
  positionOf,
  pressShortcut,
  select,
  waitForMode,
} from "./editor_page.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import { findFreePort } from "../../../tools/server/smoke_checks.ts";

const SANDBOX_DIR = new URL("../", import.meta.url);
const APPS_DIR = new URL("../../", import.meta.url);
/** Folders of the sandbox the copy leaves out (builds, tests, recordings, baselines). */
const SKIPPED = new Set([
  "dist",
  "e2e",
  "perf",
  "recordings",
  "baselines",
  "node_modules",
  "source",
  // The copy must not declare its own Deno config: without one it resolves through the root
  // workspace (`@toyart/*`, the import map), which a non-member folder with a deno.json does not.
  "deno.json",
]);
const BEHAVIOR_FILE = "src/e2e_hot_behavior.ts";

/** The local path of a file: URL. */
function localPath(url: URL): string {
  return decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, "$1");
}

/** The test Behavior: a System that writes `value` to `globalThis.__e2eHotValue` every Tick. */
function behaviorSource(value: number): string {
  return `import { definePlugin, defineSystem } from "@toyart/engine";

/** Writes a marker every Tick (editor_dev.e2e.ts changes the value while the page runs). */
const e2eHotMarker = defineSystem({
  doc: "Writes the hot reload marker of editor_dev.e2e.ts.",
  run() {
    (globalThis as { __e2eHotValue?: number }).__e2eHotValue = ${value};
  },
});

export const e2eHot = definePlugin({ name: "e2eHot", systems: { e2eHotMarker } });
`;
}

/** Copies the sandbox (without builds and tests) into a fresh folder under `apps/`. */
async function copySandbox(): Promise<string> {
  const target = localPath(new URL(`.e2e-editor-dev-${crypto.randomUUID().slice(0, 8)}/`, APPS_DIR))
    .replace(/\/$/, "");
  const copy = async (from: string, to: string) => {
    await Deno.mkdir(to, { recursive: true });
    for await (const entry of Deno.readDir(from)) {
      if (SKIPPED.has(entry.name) || entry.name.endsWith("_test.ts")) continue;
      if (entry.isDirectory) await copy(`${from}/${entry.name}`, `${to}/${entry.name}`);
      else if (entry.isFile) await Deno.copyFile(`${from}/${entry.name}`, `${to}/${entry.name}`);
    }
  };
  await copy(localPath(SANDBOX_DIR).replace(/\/$/, ""), target);
  await Deno.writeTextFile(`${target}/${BEHAVIOR_FILE}`, behaviorSource(1));
  const plugins = `${target}/src/sandbox_plugins.ts`;
  const source = await Deno.readTextFile(plugins);
  const patched = source
    .replace(
      'import { hello } from "./hello_plugin.ts";',
      'import { hello } from "./hello_plugin.ts";\nimport { e2eHot } from "./e2e_hot_behavior.ts";',
    )
    .replace(
      "[hello, sandboxReference, sandboxPhysics]",
      "[hello, sandboxReference, sandboxPhysics, e2eHot]",
    );
  assert(patched.includes("e2eHot]"), "the sandbox Plugin list was patched");
  await Deno.writeTextFile(plugins, patched);
  return target;
}

/** Collects a child stream as text. */
async function collect(stream: ReadableStream<Uint8Array>, into: string[]): Promise<void> {
  const decoder = new TextDecoder();
  for await (const chunk of stream) into.push(decoder.decode(chunk, { stream: true }));
}

/** Runs a Test Run until the marker is set, returns it, and stops the Test Run (F1, F1). */
async function markerInTestRun(page: Page): Promise<number> {
  await page.evaluate(() => {
    delete (globalThis as { __e2eHotValue?: number }).__e2eHotValue;
  });
  await page.keyboard.press("F1");
  await waitForMode(page, "play");
  await page.waitForFunction(() =>
    (globalThis as { __e2eHotValue?: number }).__e2eHotValue !== undefined
  );
  const value = await page.evaluate(() =>
    (globalThis as { __e2eHotValue?: number }).__e2eHotValue!
  );
  await page.keyboard.press("F1");
  await waitForMode(page, "edit");
  return value;
}

Deno.test({
  name: "M08: a changed Behavior is hot replaced while the editor keeps its unsaved edit",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const copy = await copySandbox();
    const port = findFreePort();
    const url = `http://localhost:${port}`;
    const server = new Deno.Command(Deno.execPath(), {
      args: [
        "run",
        "-A",
        "npm:vite",
        "--configLoader",
        "native",
        "--port",
        String(port),
        "--strictPort",
      ],
      cwd: copy,
      stdin: "null",
      stdout: "piped",
      stderr: "piped",
    }).spawn();
    const log: string[] = [];
    const reading = Promise.all([collect(server.stdout, log), collect(server.stderr, log)]);
    const browser = await launchSwiftShader();
    try {
      const deadline = Date.now() + 60_000;
      for (;;) {
        const answered = await fetch(url).then(async (r) => {
          await r.body?.cancel();
          return r.ok;
        }, () => false);
        if (answered) break;
        if (Date.now() > deadline) throw new Error(`Vite did not answer:\n${log.join("")}`);
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
      page.setDefaultTimeout(120_000);
      const consoleErrors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error" && !EXPECTED_CONSOLE_ERROR.test(m.text())) {
          consoleErrors.push(m.text());
        }
      });
      page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
      await page.goto(`${url}/?level=level.assets-demo&quality=low&renderer=webgl2`);
      await waitUntilReady(page, consoleErrors);
      const loadId = await page.evaluate(() => (globalThis as { __loadId?: string }).__loadId);

      await openEditor(page);
      // An unsaved edit: a Move gizmo drag of crate-1.
      await select(page, ["crate-1"]);
      const before = (await positionOf(page, "crate-1"))!;
      await pressShortcut(page, "KeyW");
      await frameSelection(page); // the docks may cover where the Edit State's view shows it
      await dragGizmo(page, "move-x", 60, 0);
      const editedX = (await positionOf(page, "crate-1"))!.x;
      assert(editedX !== before.x, "the drag moved crate-1");
      assertEquals((await editorState(page)).dirty, true);

      // 1. The marker before the change.
      assertEquals(await markerInTestRun(page), 1);

      // 2. Change the Behavior; the engine reports the hot replace.
      await Deno.writeTextFile(`${copy}/${BEHAVIOR_FILE}`, behaviorSource(2));
      await page.waitForFunction(() =>
        // deno-lint-ignore no-window
        window.__toyart!.logs({ category: "engine" }).some((r) =>
          r.message.startsWith("Hot reload:")
        )
      );

      // 3. New code in the next Test Run; the edit and the dirty marker stay; no page reload.
      assertEquals(await markerInTestRun(page), 2);
      assertEquals((await positionOf(page, "crate-1"))!.x, editedX);
      assertEquals((await editorState(page)).dirty, true);
      assertEquals(
        await page.evaluate(() => (globalThis as { __loadId?: string }).__loadId),
        loadId,
        "the page did not reload",
      );
      assertEquals(consoleErrors, []);
    } finally {
      await browser.close();
      try {
        server.kill("SIGTERM");
      } catch {
        // already exited
      }
      await server.status;
      await reading.catch(() => {});
      await Deno.remove(copy, { recursive: true }).catch(() => {});
    }
  },
});
