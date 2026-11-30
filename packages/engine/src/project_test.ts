/**
 * Project Definitions (M04 §11.1, §14.1): `defineProject` validation (TAE9012) and freezing, the
 * content URL, and how createGame reads a project: Plugins after the engine's, input merged per
 * Action/Axis name with options winning, the start Level precedence and TAE9011, the asset options
 * (manifest and source defaults, options winning) and the headless `file:` fetch of the content.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  createGame,
  defineLevel,
  definePlugin,
  defineProject,
  type InputOptions,
  isToyArtError,
  projectContentUrl,
  ToyArtError,
} from "../mod.ts";
import { resolveAssetOptions, resolveInputOptions, resolveStartLevel } from "./resolve_options.ts";

const PROJECT_URL = "file:///repo/apps/test/toyart.project.ts";

/** Input options declaring Actions this test Game invents (not in the InputActions type map). */
function withActions(actions: Record<string, string[]>, extra: object = {}): InputOptions {
  return { actions, ...extra } as unknown as InputOptions;
}

function throwsCode(fn: () => unknown, code: "TAE9011" | "TAE9012"): ToyArtError {
  const error = assertThrows(fn, ToyArtError);
  assert(isToyArtError(error, code), `expected ${code}, got ${error.code}: ${error.message}`);
  return error;
}

Deno.test("defineProject accepts editor extension loaders and rejects anything else (M08 §3.1)", () => {
  const loader = () =>
    Promise.resolve({ default: { kind: "editorExtension", name: "x" } as const });
  const project = defineProject({
    name: "app",
    projectUrl: PROJECT_URL,
    editor: { extensions: [loader] },
  });
  assertEquals(project.editor?.extensions, [loader]);
  throwsCode(
    () =>
      defineProject({
        name: "app",
        projectUrl: PROJECT_URL,
        editor: { extensions: ["./ext.ts"] as never },
      }),
    "TAE9012",
  );
});

Deno.test("defineProject validates the name, startLevel and Level Script names (TAE9012)", () => {
  const project = defineProject({
    name: "my-game",
    projectUrl: PROJECT_URL,
    startLevel: "level.a",
  });
  assert(Object.isFrozen(project));
  throwsCode(() => defineProject({ name: "My App", projectUrl: PROJECT_URL }), "TAE9012");
  throwsCode(
    () => defineProject({ name: "app", projectUrl: PROJECT_URL, startLevel: "prefab.a" }),
    "TAE9012",
  );
  throwsCode(
    () => defineProject({ name: "app", projectUrl: PROJECT_URL, levelScripts: { Bad: () => {} } }),
    "TAE9012",
  );
  throwsCode(() => defineProject({ name: "app", projectUrl: "not a url" }), "TAE9012");
});

Deno.test("projectContentUrl resolves contentDir next to the project module", () => {
  const project = defineProject({ name: "app", projectUrl: PROJECT_URL });
  assertEquals(projectContentUrl(project).href, "file:///repo/apps/test/content/");
  const custom = defineProject({ name: "app", projectUrl: PROJECT_URL, contentDir: "data/main" });
  assertEquals(projectContentUrl(custom).href, "file:///repo/apps/test/data/main/");
});

Deno.test("input: options merge over the project per Action and Axis name; scalars win when set", () => {
  const project = defineProject({
    name: "app",
    projectUrl: PROJECT_URL,
    input: withActions({ jump: ["KeyJ"], pause: ["KeyP"] }, { deadzone: 0.2 }),
  });
  assertEquals(resolveInputOptions({ project }), project.input);
  assertEquals(
    resolveInputOptions({ project, input: { actions: { jump: ["Space"] } } }),
    withActions({ jump: ["Space"], pause: ["KeyP"] }, { deadzone: 0.2 }),
  );
  assertEquals(
    resolveInputOptions({ project, input: { deadzone: 0.1 } })?.deadzone,
    0.1,
  );
});

/** A file: URL of a local path (Windows drive letters included). */
function toFileUrl(path: string): URL {
  const posix = path.replaceAll("\\", "/");
  return new URL(posix.startsWith("/") ? `file://${posix}` : `file:///${posix}`);
}

/** A temporary project folder with an empty manifest in content/; returns its project module URL. */
async function tempProjectUrl(
  manifest: object = EMPTY_MANIFEST,
): Promise<{ url: string; dir: string }> {
  const dir = await Deno.makeTempDir({ prefix: "toyart_project_" });
  await Deno.mkdir(`${dir}/content`);
  await Deno.writeTextFile(`${dir}/content/assets.manifest.json`, JSON.stringify(manifest));
  return { url: toFileUrl(`${dir}/toyart.project.ts`).href, dir };
}

const EMPTY_MANIFEST = { type: "assetManifest", formatVersion: 1, importer: 1, assets: {} };

Deno.test("createGame({ headless, project }) declares the project's Actions and Plugins", async () => {
  const projectPlugin = definePlugin({ name: "projectTest" });
  const { url, dir } = await tempProjectUrl();
  const project = defineProject({
    name: "app",
    projectUrl: url,
    plugins: [projectPlugin],
    input: withActions({ pause: ["KeyP"] }),
  });
  const extra = definePlugin({ name: "extraTest" });
  const game = createGame({ headless: true, project, plugins: [extra] });
  await game.start();
  const names = game.registry.plugins().map((plugin) => plugin.name);
  assertEquals(names.slice(-3), ["engine", "projectTest", "extraTest"]);
  game.input.press("pause" as never); // a declared Action: no TAE3001
  game.step(1);
  game.stop();
  await Deno.remove(dir, { recursive: true });
});

Deno.test("headless project: the manifest is fetched from the content folder through a file: URL", async () => {
  const note = new TextEncoder().encode("{}");
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", note)))
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const manifest = {
    ...EMPTY_MANIFEST,
    assets: {
      "data.note": {
        type: "data",
        file: "data/note.json",
        hash: `sha256-${hash}`,
        size: 2,
        deps: [],
      },
    },
  };
  const { url, dir } = await tempProjectUrl(manifest);
  try {
    const project = defineProject({ name: "app", projectUrl: url });
    const game = createGame({ headless: true, project });
    await game.start();
    assertEquals(game.assets.manifest.ids(), ["data.note"]);
    assertEquals(game.assets.entry("data.note")?.file, "data/note.json");
    game.stop();
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("asset options: project defaults (manifest, source by kind of Game); options.assets win", () => {
  const project = defineProject({
    name: "app",
    projectUrl: PROJECT_URL,
    contentUrl: "data/",
    assets: { verifyHashes: false },
  });
  const headless = resolveAssetOptions({ project }, "headless", "/");
  assertEquals(headless.manifest, "assets.manifest.json");
  assertEquals(headless.verifyHashes, false);
  assertEquals(headless.source?.description, "http file:///repo/apps/test/content/");
  const browser = resolveAssetOptions({ project }, "browser", "/game");
  assertEquals(browser.source?.description, "http /game/data/");
  const manifest = { ...EMPTY_MANIFEST } as never;
  const given = resolveAssetOptions({ project, assets: { manifest, verifyHashes: true } });
  assertEquals(given.manifest, manifest);
  assertEquals(given.verifyHashes, true);
  // Without a project and assets: no manifest (empty registry, M03 behaviour); no headless source.
  assertEquals(resolveAssetOptions({}, "headless"), {});
  assertEquals(resolveAssetOptions({}, "browser", "/").source?.description, "http /content/");
});

Deno.test("start Level: options.level > options.startLevel > project.startLevel; TAE9011 for both", () => {
  const project = defineProject({ name: "app", projectUrl: PROJECT_URL, startLevel: "level.p" });
  const code = defineLevel({ name: "codeLevel" });
  assertEquals(resolveStartLevel({ project }), "level.p");
  assertEquals(resolveStartLevel({ project, startLevel: "level.s" }), "level.s");
  assertEquals(resolveStartLevel({ project, level: code }), code);
  throwsCode(() => resolveStartLevel({ level: code, startLevel: "level.s" }), "TAE9011");
});
