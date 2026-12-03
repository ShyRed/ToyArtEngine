/**
 * The Vite content plugin (AST-09, M04 §10.9, D15): the dev server serves the live manifest and the
 * files it lists (never `source/` or sidecars), turns file events into one `toyart:content-changed`
 * event per changed Asset (documents carry their text), never triggers a page reload for content
 * files, and the build emits the committed manifest plus every listed file with its hash checked.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { contentHash } from "../src/content_hash.ts";
import { CONTENT_CHANGED_EVENT, type ContentChange } from "../src/dev/content_changes.ts";
import { collectBuildContent } from "./build_content.ts";
import { joinPath, toPosixPath } from "./content_paths.ts";
import { devContentBase, toyartContentPlugin } from "./content_plugin.ts";
import { attachDevContent, type ContentMiddleware } from "./dev_content_server.ts";
import { RESCAN_DELAY_MS } from "./live_content.ts";

const encode = (text: string) => new TextEncoder().encode(text);
const LEVEL = JSON.stringify({ type: "level", formatVersion: 2, id: "level.e2e-hot" });

/**
 * Waits until `done()` holds, up to 5 s: a rescan runs `RESCAN_DELAY_MS` after an event, but a busy
 * machine (the full verify) can take several times that to read the files.
 */
async function waitUntil(done: () => boolean): Promise<void> {
  const end = Date.now() + 5_000;
  while (!done() && Date.now() < end) await wait(RESCAN_DELAY_MS);
}

/** A temp content root with a committed manifest listing one imported mesh, a level, a source and a sidecar. */
async function contentRoot(): Promise<string> {
  const root = toPosixPath(await Deno.makeTempDir({ prefix: "toyart-content-" }));
  await Deno.mkdir(`${root}/imported`);
  await Deno.mkdir(`${root}/source`);
  await Deno.mkdir(`${root}/levels`);
  await Deno.writeTextFile(`${root}/imported/mesh.toy.glb`, "glb");
  await Deno.writeTextFile(`${root}/source/toy.glb`, "raw");
  await Deno.writeTextFile(`${root}/source/toy.glb.asset.json`, "{}");
  await Deno.writeTextFile(`${root}/levels/e2e-hot.level.json`, LEVEL);
  const manifest = {
    type: "assetManifest",
    formatVersion: 1,
    importer: 1,
    assets: {
      "mesh.toy": {
        type: "mesh",
        file: "imported/mesh.toy.glb",
        hash: await contentHash(encode("glb")),
        size: 3,
        deps: [],
      },
    },
  };
  await Deno.writeTextFile(`${root}/assets.manifest.json`, JSON.stringify(manifest, null, 2));
  return root;
}

/** A fake dev server host recording middleware, watcher and sends. */
function fakeHost(rootDir: string) {
  const sent: ContentChange[] = [];
  let middleware: ContentMiddleware | undefined;
  let onFile: (file: string) => void = () => {};
  const warnings: string[] = [];
  const attached = attachDevContent({
    rootDir,
    base: "/content/",
    watch: (callback) => {
      onFile = callback;
    },
    send: (payload) => {
      assertEquals([payload.type, payload.event], ["custom", CONTENT_CHANGED_EVENT]);
      sent.push(payload.data);
    },
    use: (handler) => {
      middleware = handler;
    },
    warn: (message) => warnings.push(message),
  });
  /** Run one GET through the middleware: status and body, or "next". */
  const get = (url: string) =>
    new Promise<{ status: number; body: string } | "next">((resolve) => {
      let status = 0;
      middleware?.({ url, method: "GET" }, {
        get statusCode() {
          return status;
        },
        set statusCode(value: number) {
          status = value;
        },
        setHeader: () => {},
        end: (body) =>
          resolve({
            status,
            body: typeof body === "string" ? body : new TextDecoder().decode(body),
          }),
      }, () => resolve("next"));
    });
  return { sent, warnings, get, fileEvent: (file: string) => onFile(file), ...attached };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

Deno.test("the dev server serves the live manifest and listed files; never source/ or sidecars", async () => {
  const root = await contentRoot();
  try {
    const host = fakeHost(root);
    const manifest = await host.get("/content/assets.manifest.json");
    assert(manifest !== "next" && manifest.status === 200);
    const live = JSON.parse(manifest.body);
    assertEquals(Object.keys(live.assets), ["level.e2e-hot", "mesh.toy"]); // the level needs no import
    assertEquals(await host.get("/content/imported/mesh.toy.glb"), { status: 200, body: "glb" });
    assertEquals(await host.get("/content/levels/e2e-hot.level.json?t=1"), {
      status: 200,
      body: LEVEL,
    });
    for (
      const url of [
        "/content/source/toy.glb",
        "/content/source/toy.glb.asset.json",
        "/content/other.json",
        "/content/../x",
      ]
    ) {
      const response = await host.get(url);
      assert(response !== "next" && response.status === 404, url);
    }
    assertEquals(await host.get("/src/main.ts"), "next");
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("a saved document sends one change with its text; ignored files send nothing; removal says so", async () => {
  const root = await contentRoot();
  try {
    const host = fakeHost(root);
    await host.ready;
    const moved = JSON.stringify({
      type: "level",
      formatVersion: 2,
      id: "level.e2e-hot",
      note: "moved",
    });
    await Deno.writeTextFile(`${root}/levels/e2e-hot.level.json`, moved);
    host.fileEvent(`${root}/levels/e2e-hot.level.json`.replaceAll("/", "\\")); // Windows watcher path
    host.fileEvent(`${root}/levels/e2e-hot.level.json`); // the second event of one save
    host.fileEvent(`${root}/source/toy.glb`);
    await waitUntil(() => host.sent.length >= 1);
    await wait(RESCAN_DELAY_MS * 4); // nothing else arrives (the second event, the ignored file)
    assertEquals(host.sent, [{
      id: "level.e2e-hot",
      file: "levels/e2e-hot.level.json",
      hash: await contentHash(encode(moved)),
      text: moved,
    }]);
    await Deno.remove(`${root}/levels/e2e-hot.level.json`);
    host.fileEvent(`${root}/levels/e2e-hot.level.json`);
    await waitUntil(() => host.sent.length >= 2);
    assertEquals(host.sent[1].removed, true);
    assertEquals(host.warnings, []);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("the plugin returns [] from handleHotUpdate for content files only (no page reload)", () => {
  const plugin = toyartContentPlugin({ root: "content" });
  assertEquals(plugin.name, "toyart-content");
  const configResolved = plugin.configResolved as (
    config: { root: string; command: string },
  ) => void;
  configResolved({ root: "D:/app", command: "serve" });
  const hot = plugin.handleHotUpdate as (context: { file: string }) => unknown;
  assertEquals(hot({ file: "D:\\app\\content\\levels\\a.level.json" }), []);
  assertEquals(hot({ file: "D:/app/src/main.ts" }), undefined);
});

Deno.test("with a non-root Vite base the dev server serves content under base + content/", async () => {
  assertEquals(devContentBase("/game/", "/content/"), "/game/content/");
  assertEquals(devContentBase("/", "/content/"), "/content/");
  assertEquals(devContentBase("./", "/content/"), "/content/");
  assertEquals(devContentBase(undefined, "/assets/"), "/assets/");
  const root = await contentRoot();
  try {
    const plugin = toyartContentPlugin({ root: "." });
    (plugin.configResolved as (config: unknown) => void)({
      root,
      command: "serve",
      base: "/game/",
    });
    let middleware:
      | ((request: unknown, response: unknown, next: () => void) => void)
      | undefined;
    (plugin.configureServer as (server: unknown) => void)({
      watcher: { add: () => {}, on: () => {} },
      ws: { send: () => {} },
      middlewares: {
        use: (handler: typeof middleware) => {
          middleware = handler;
        },
      },
      config: { logger: { warn: () => {} } },
    });
    const get = (url: string) =>
      new Promise<number | "next">((resolve) => {
        let status = 0;
        middleware!({ url, method: "GET" }, {
          get statusCode() {
            return status;
          },
          set statusCode(value: number) {
            status = value;
          },
          setHeader: () => {},
          end: () => resolve(status),
        }, () => resolve("next"));
      });
    assertEquals(await get("/game/content/assets.manifest.json"), 200);
    assertEquals(await get("/game/content/imported/mesh.toy.glb"), 200);
    assertEquals(await get("/game/content/source/toy.glb"), 404);
    assertEquals(await get("/game/content/source/toy.glb.asset.json"), 404);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("the build emits the committed manifest and every listed file; a stale file is TAE7105", async () => {
  const root = await contentRoot();
  try {
    const files = await collectBuildContent(root);
    assertEquals(files.map((file) => file.file), ["assets.manifest.json", "imported/mesh.toy.glb"]);
    await Deno.writeTextFile(joinPath(root, "imported/mesh.toy.glb"), "changed");
    assert(isToyArtError(await assertRejects(() => collectBuildContent(root)), "TAE7105"));
    await Deno.remove(joinPath(root, "assets.manifest.json"));
    assertEquals(await collectBuildContent(root), []);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});
