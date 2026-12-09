/**
 * The M04 assets e2e test (§17.4, own CI shard `assets`): the sandbox **Vite dev server** (started
 * here with the sandbox config on port 5185, so the content plugin serves `content/` with hot
 * reload) and one SwiftShader Chromium page at 480×270, `low` quality, on `level.assets-demo`.
 * Five scenarios run in that one page session to keep the shard cheap:
 *
 * 1. Exit 1 (browser half): the skinned wind-up toy is drawn (`renderInfo().models.skinned ≥ 1`)
 *    with its outline (player hulls on `low`; after walking, the toy's silhouette, found by
 *    capturing it shown and hidden, has a dark edge and passes the checklist readability probe).
 *    The Draco crate is `ready` and the decoder fetched is three's glTF-only `draco_decoder.wasm`
 *    (about 192 kB, `DRACO_GLTF_CONFIG`); the felt rug's KTX2 texture is `ready`; the shader stages
 *    stay within the `low` program budget plus 12 (§12.3).
 * 2. Exit 4: the pedestal's missing `mesh.prop-new` draws exactly one checker toy block and logs
 *    TAE7004 naming the Asset (plus the registry's TAE7001 for the unknown ID, which §10.5 logs once
 *    per ID on acquire); no other warning or error, on the console or in `errors()`.
 * 3. AST-10 lease leak: reloading `level.assets-demo` returns every Asset's ref count to its value
 *    after the first load.
 * 4. Exit 6 hot reload: rewriting a Level file on disk (`content/levels/e2e-hot.level.json`,
 *    git-ignored, deleted in `finally`) moves `crate-a` by 2 m in the running page without a page
 *    reload (`window.__loadId` unchanged); "within 1 s" is a timing budget (`timing_budget.ts`).
 * 5. D16: a hostile Level document carrying `__proto__` keys is rejected (TAE7201/TAE7208) and
 *    `Object.prototype` stays clean.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { readVisualManifest } from "../../../tools/visual/visual_manifest.ts";
import {
  crateX,
  DEV_SERVER_PORT,
  EXPECTED_CODES,
  EXPECTED_CONSOLE_ERROR,
  HOT_LEVEL_FILE,
  hotLevel,
  refCounts,
  startDevServer,
  waitForReady,
  waitUntilReady,
} from "./assets_page.ts";
import { readableAgainstSurround } from "./checklist_probes.ts";
import { waitFrames } from "./perf_page.ts";
import { capturePixels, launchSwiftShader, renderFrames } from "./sandbox_page.ts";
import { changedMask, maskBounds, silhouetteEdge } from "./silhouette.ts";
import { checkTimingBudget } from "./timing_budget.ts";

const VIEWPORT = { width: 480, height: 270 } as const;
const QUERY = "quality=low&renderer=webgl2&level=assetsDemo&automation=1";
/** Assets the page must load: the skinned toy, the Draco crate and the felt rug's KTX2 texture. */
const LOADED_ASSETS = ["mesh.char-windup-toy", "mesh.prop-draco-crate", "texture.felt-dots"];
/** Frames the camera rig needs to come to rest after the toy stops. */
const SETTLE_FRAMES = 120;
/** Shader stages `assets-demo` may add on `low` over the M03 budget (§12.3). */
const EXTRA_PROGRAMS = 12;

const manifest = await readVisualManifest(new URL("../baselines/manifest.json", import.meta.url));

/** One fetched Draco decoder wasm. */
interface DracoFetch {
  readonly url: string;
  readonly bytes: number;
}

/** Scenario 1: skinned toy, outline, Draco, KTX2, program budget. Leaves the Player hidden. */
async function skinnedToyAndLoaders(page: Page, dracoFetches: readonly DracoFetch[]) {
  await waitForReady(page, LOADED_ASSETS);
  await renderFrames(page, 5);
  const info = await page.evaluate(() =>
    // deno-lint-ignore no-window
    window.toyart!.renderInfo()
  );
  assert(info.models.skinned >= 1, `skinned models: ${JSON.stringify(info.models)}`);
  assertEquals(info.models.loading, 0);
  assert(info.effects.hullRoles.includes("player"), "the Player keeps its hull on low");
  const budget = manifest.programBudget.low + EXTRA_PROGRAMS;
  assert(info.programs <= budget, `${info.programs} shader stages > ${budget} on low`);

  // Three's glTF-only Draco decoder (DRACO_GLTF_CONFIG), not the full one (285.7 kB).
  assertEquals(dracoFetches.length, 1, `Draco wasm fetches: ${JSON.stringify(dracoFetches)}`);
  const [draco] = dracoFetches;
  assert(draco.url.includes("/gltf/"), `not the glTF decoder: ${draco.url}`);
  assert(draco.bytes > 150_000 && draco.bytes < 250_000, `decoder size ${draco.bytes} B`);

  // Walk right for a second, stop, and capture the toy shown and hidden (same Tick, paused): the
  // difference is where it is drawn (`screenRect` measures mesh geometry, and a model slot is a
  // group). Its top edge must carry the dark hull outline, and the checklist readability probe
  // must pass on that rectangle.
  await page.keyboard.down("KeyD");
  await renderFrames(page, 60);
  await page.keyboard.up("KeyD");
  // deno-lint-ignore no-window
  await page.evaluate(() => window.toyart!.pause());
  await renderFrames(page, SETTLE_FRAMES); // the camera rig keeps easing per Frame while paused
  const shown = await capturePixels(page, VIEWPORT);
  await page.evaluate(() => {
    // deno-lint-ignore no-window
    const t = window.toyart!;
    t.set(t.query("animator")[0], "hidden", {});
  });
  // One worked Frame (its cull applies `hidden`), not one animation frame: paused, the Frame Rate
  // Cap works at most 30 fps (M18 §7), and while the first capture's readback held the draw the
  // cheap Frames ran every other animation frame, so the next one may do no Frame work at all.
  await waitFrames(page, 1);
  const hidden = await capturePixels(page, VIEWPORT);
  // deno-lint-ignore no-window
  await page.evaluate(() => window.toyart!.resume());
  const mask = changedMask(shown, hidden);
  const rect = maskBounds(mask, VIEWPORT.width);
  assert(rect !== null && rect.width >= 6 && rect.height >= 8, `toy: ${JSON.stringify(rect)}`);
  const edge = silhouetteEdge(shown, hidden, mask);
  assert(edge.darkShare >= 0.5, `no outline on the toy: ${JSON.stringify(edge)}`);
  const probe = readableAgainstSurround("windupToy", shown, rect);
  assert(probe.pass, `the toy does not read against its surround: ${probe.detail}`);
}

/** Scenario 2: the pedestal's placeholder and its TAE7004 (with TAE7001); nothing else logged. */
async function placeholderAndWarning(page: Page) {
  const models = await page.evaluate(() =>
    // deno-lint-ignore no-window
    window.toyart!.renderInfo().models
  );
  assertEquals(models.placeholders, 1, JSON.stringify(models));
  const errors = await page.evaluate(() =>
    // deno-lint-ignore no-window
    window.toyart!.errors().map((e) => ({
      code: e.code,
      assetId: e.details.assetId ?? e.details.id, // TAE7004 names assetId, TAE7001 id
    }))
  );
  // TAE1105 (catch-up limit) only reports SwiftShader stalls while shaders compile.
  assertEquals(
    errors.filter((e) => e.code !== "TAE1105"),
    EXPECTED_CODES.map((code) => ({ code, assetId: "mesh.prop-new" })),
  );
}

/** Scenario 3: reload the Level; every ref count returns to its post-load value. */
async function noLeakedLeases(page: Page) {
  const before = await refCounts(page);
  // deno-lint-ignore no-window
  await page.evaluate(() => window.__toyart!.loadLevel("level.assets-demo"));
  await waitForReady(page, LOADED_ASSETS);
  await renderFrames(page, 3);
  assertEquals(await refCounts(page), before);
}

/** Scenario 4: a Level edit on disk reaches the page within 1 s, without a reload. */
async function hotReload(page: Page) {
  const loadId = await page.evaluate(() => (globalThis as { __loadId?: string }).__loadId);
  assert(typeof loadId === "string", "main.ts sets window.__loadId");
  // deno-lint-ignore no-window
  await page.evaluate(() => window.__toyart!.loadLevel("level.e2e-hot"));
  assertEquals(await crateX(page), 0);

  const writeTime = Date.now();
  await Deno.writeTextFile(HOT_LEVEL_FILE, hotLevel(2));
  await page.waitForFunction(
    () => {
      // deno-lint-ignore no-window
      const crate = window.toyart!.inspect("crate-a") as
        | { transform: { position: { x: number } } }
        | null;
      return crate?.transform.position.x === 2;
    },
    undefined,
    { timeout: 10_000 },
  );
  const reload = await page.evaluate(() =>
    // deno-lint-ignore no-window
    window.toyart!.lastHotReload()
  );
  assert(reload !== null, "lastHotReload() records the apply");
  assertEquals([reload.assetId, reload.changed], ["level.e2e-hot", 1]);
  // The apply itself is asserted above (the crate moved, `lastHotReload()` names the Level); the
  // file watcher's latency is a timing budget.
  checkTimingBudget({
    name: "hot reload of level.e2e-hot",
    measuredMs: reload.appliedAt - writeTime,
    limitMs: 1_000,
    detail: "from the file write to lastHotReload().appliedAt",
  });
  assertEquals(
    await page.evaluate(() => (globalThis as { __loadId?: string }).__loadId),
    loadId,
    "the page did not reload",
  );
}

/** Scenario 5: a hostile document is rejected and cannot reach Object.prototype (D16). */
async function hostileDocument(page: Page) {
  const outcome = await page.evaluate(async () => {
    const hostile = JSON.parse(`{
      "type": "level", "formatVersion": 2, "id": "level.e2e-hostile", "name": "e2eHostile",
      "settings": { "style": { "blend": { "diorama": 1 },
        "overrides": { "materials": { "__proto__": { "w": 7 } } } } },
      "componentVersions": { "transform": 1, "__proto__": { "w": 7 } },
      "entities": [{ "id": "a", "transform": {}, "__proto__": { "w": 7 } }]
    }`);
    let code = "resolved";
    try {
      // deno-lint-ignore no-window
      await window.__toyart!.loadLevel(hostile);
    } catch (error) {
      code = (error as { code?: string }).code ?? String(error);
    }
    return { code, polluted: ({} as Record<string, unknown>).w !== undefined };
  });
  assert(["TAE7201", "TAE7208"].includes(outcome.code), `hostile Level: ${outcome.code}`);
  assertEquals(outcome.polluted, false);
}

Deno.test({
  name: "assets demo on the dev server: skinned toy, loaders, placeholder, leases, hot reload, D16",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await Deno.writeTextFile(HOT_LEVEL_FILE, hotLevel(0));
    const server = await startDevServer();
    const browser = await launchSwiftShader();
    try {
      const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
      page.setDefaultTimeout(120_000);
      const consoleErrors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error" && !EXPECTED_CONSOLE_ERROR.test(m.text())) {
          consoleErrors.push(m.text());
        }
      });
      page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
      const dracoFetches: DracoFetch[] = [];
      page.on("response", async (response) => {
        const url = response.url();
        if (!/draco[^/]*\.wasm/i.test(url)) return;
        dracoFetches.push({ url, bytes: (await response.body()).length });
      });
      await page.goto(`http://localhost:${DEV_SERVER_PORT}/?${QUERY}`);
      await waitUntilReady(page, consoleErrors);

      await skinnedToyAndLoaders(page, dracoFetches);
      await placeholderAndWarning(page);
      await noLeakedLeases(page);
      await hotReload(page);
      assertEquals(consoleErrors, []);
      await hostileDocument(page);
      // The rejected document is logged once, as the error it was rejected with.
      assertEquals(consoleErrors.map((text) => text.split(" ", 2).join(" ")), ["[level] TAE7201"]);
    } finally {
      await browser.close();
      await server.close();
      await Deno.remove(HOT_LEVEL_FILE).catch(() => {});
    }
  },
});
