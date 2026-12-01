/**
 * Support for `server.e2e.ts` (M06 contract §16.3): a temp copy of the sandbox content root, the
 * sandbox Vite dev server watching that copy (started here, on a free port), and the DevHost
 * (`dotnet run -c Debug` in Development on a free port, with a temp database and data root, its
 * dev proxy pointing at that Vite server and `Dev:ViteCommand` never used because Vite already
 * answers). Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { PluginOption, UserConfig, ViteDevServer } from "vite";
import { createServer } from "vite";
import { toyartContentPlugin } from "@toyart/engine/vite";
import sandboxViteConfig from "../vite.config.ts";
import { findFreePort, waitForHttp } from "../../../tools/server/smoke_checks.ts";

/** The Project id of the sandbox (DevHost `ToyArt:Project:Id`). */
export const SANDBOX_PROJECT_ID = "sandbox";
/** The Level document the test saves (lives only in the temp content copy). */
export const SERVER_LEVEL_ID = "level.e2e-server";
/** The DevHost may need to build first: `dotnet run -c Debug` restores and compiles. */
const DEV_HOST_TIMEOUT_MS = 240_000;

const SANDBOX_DIR = new URL("../", import.meta.url);
const REPO_DIR = new URL("../../../", import.meta.url);

/** The local path of a file: URL ("/D:/repo/" becomes "D:/repo/" on Windows). */
export function localPath(url: URL): string {
  return decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, "$1");
}

/** `level.e2e-server`: a floor, `crate-a` at `crateX` (a plain mesh) and a camera. */
export function serverLevel(crateX: number): Record<string, unknown> {
  const box = (size: { x: number; y: number; z: number }) => ({
    shape: "roundedBox",
    size,
    color: "light-wood",
    family: "wood",
  });
  return {
    type: "level",
    formatVersion: 2,
    id: SERVER_LEVEL_ID,
    name: "e2eServer",
    settings: { perspective: "full3d", style: "diorama" },
    componentVersions: { camera: 1, mesh: 1, transform: 1 },
    entities: [
      {
        id: "floor",
        transform: { position: { x: 0, y: -0.25, z: 0 } },
        mesh: box({ x: 12, y: 0.5, z: 8 }),
      },
      {
        id: "crate-a",
        transform: { position: { x: crateX, y: 0.3, z: 0 } },
        mesh: box({ x: 0.8, y: 0.6, z: 0.6 }),
      },
      { id: "camera", camera: {} },
    ],
  };
}

/** Copies `from` into `to` recursively, leaving out `source/` folders (never served). */
async function copyTree(from: string, to: string): Promise<void> {
  await Deno.mkdir(to, { recursive: true });
  for await (const entry of Deno.readDir(from)) {
    const source = `${from}/${entry.name}`;
    const target = `${to}/${entry.name}`;
    if (entry.isDirectory) {
      if (entry.name !== "source") await copyTree(source, target);
    } else if (entry.isFile) {
      await Deno.copyFile(source, target);
    }
  }
}

/** A temp folder with `content/` (a copy of the sandbox content plus `levels/e2e-server.level.json`) and `server/` (database, data root). */
export interface TempRoots {
  readonly root: string;
  readonly content: string;
  readonly database: string;
  readonly dataRoot: string;
  /** The Level file the test edits and the server saves. */
  readonly levelFile: string;
  remove(): Promise<void>;
}

/** Creates the temp roots. */
export async function createTempRoots(): Promise<TempRoots> {
  const root = (await Deno.makeTempDir({ prefix: "toyart-server-e2e-" })).replaceAll("\\", "/");
  const content = `${root}/content`;
  await copyTree(localPath(new URL("content/", SANDBOX_DIR)).replace(/\/$/, ""), content);
  const levelFile = `${content}/levels/e2e-server.level.json`;
  await Deno.writeTextFile(levelFile, JSON.stringify(serverLevel(0), null, 2) + "\n");
  await Deno.mkdir(`${root}/server`, { recursive: true });
  return {
    root,
    content,
    database: `${root}/server/toyart-e2e.db`,
    dataRoot: `${root}/server/data`,
    levelFile,
    remove: () => Deno.remove(root, { recursive: true }).catch(() => {}),
  };
}

/** True for the sandbox config's content plugin (replaced by one watching the temp copy). */
function isContentPlugin(plugin: PluginOption): boolean {
  return typeof plugin === "object" && plugin !== null && !Array.isArray(plugin) &&
    "name" in plugin && plugin.name === "toyart-content";
}

/** The sandbox Vite dev server on `port`, serving and watching `contentDir` instead of `content/`. */
export async function startVite(contentDir: string, port: number): Promise<ViteDevServer> {
  const base: UserConfig = sandboxViteConfig;
  const plugins = (base.plugins ?? []).map((plugin) =>
    isContentPlugin(plugin) ? toyartContentPlugin({ root: contentDir }) : plugin
  );
  const server = await createServer({
    ...base,
    configFile: false,
    root: localPath(SANDBOX_DIR),
    plugins,
    server: { ...base.server, port, strictPort: true },
    clearScreen: false,
    logLevel: "warn",
  });
  await server.listen();
  return server;
}

/** The running DevHost. */
export interface DevHost {
  /** `http://127.0.0.1:<port>`. */
  readonly origin: string;
  /** Everything it printed so far. */
  readonly log: string[];
  stop(): Promise<void>;
}

async function collect(stream: ReadableStream<Uint8Array>, into: string[]): Promise<void> {
  const decoder = new TextDecoder();
  for await (const chunk of stream) into.push(decoder.decode(chunk, { stream: true }));
}

/** Kills `process` and, on Windows, the DevHost child `dotnet run` started. */
async function killTree(process: Deno.ChildProcess): Promise<void> {
  if (Deno.build.os === "windows") {
    await new Deno.Command("taskkill", {
      args: ["/PID", String(process.pid), "/T", "/F"],
      stdout: "null",
      stderr: "null",
    }).output().catch(() => {});
  }
  try {
    process.kill("SIGTERM"); // dotnet run forwards SIGTERM to the app on Unix
  } catch {
    // already exited
  }
  await process.status;
}

/**
 * Starts the DevHost in Development and waits until `/healthz` answers. `env` adds configuration
 * (`TOYART__...` variables) for one test; `origin` reuses an address (a restart under open pages).
 */
export async function startDevHost(
  roots: TempRoots,
  viteUrl: string,
  env: Readonly<Record<string, string>> = {},
  origin: string = `http://127.0.0.1:${findFreePort()}`,
): Promise<DevHost> {
  const process = new Deno.Command("dotnet", {
    args: [
      "run",
      "-c",
      "Debug",
      "--no-launch-profile",
      "--project",
      localPath(new URL("server/hosts/ToyArtEngine.DevHost/", REPO_DIR)),
      "--",
      "--urls",
      origin,
    ],
    cwd: roots.root,
    env: {
      ASPNETCORE_ENVIRONMENT: "Development",
      TOYART__PROJECT__ID: SANDBOX_PROJECT_ID,
      TOYART__PROJECT__STORAGE: "files",
      TOYART__PROJECT__CONTENTROOT: roots.content,
      TOYART__STORAGE__DATABASEPATH: roots.database,
      TOYART__STORAGE__DATAROOT: roots.dataRoot,
      TOYART__DEV__VITEURL: viteUrl,
      ...env,
    },
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  }).spawn();
  const log: string[] = [];
  const reading = Promise.all([collect(process.stdout, log), collect(process.stderr, log)]);
  const stop = async () => {
    await killTree(process);
    await reading.catch(() => {});
  };
  const exited = process.status.then((status) => {
    throw new Error(`the DevHost exited early (code ${status.code})`);
  });
  exited.catch(() => {}); // observed through the race below
  try {
    await Promise.race([
      waitForHttp(`${origin}/healthz`, async (response) => {
        await response.body?.cancel();
        return response.status === 200;
      }, { timeoutMs: DEV_HOST_TIMEOUT_MS, intervalMs: 500 }),
      exited,
    ]);
  } catch (error) {
    await stop();
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${reason}; DevHost output:\n${log.join("")}`);
  }
  return { origin, log, stop };
}

/** A guest session's access token (Development: every Account may edit the Project, §9.6). */
export async function guestToken(origin: string): Promise<string> {
  const response = await fetch(`${origin}/api/auth/guest`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  if (response.status !== 201) {
    throw new Error(`POST /api/auth/guest answered ${response.status}: ${await response.text()}`);
  }
  return ((await response.json()) as { accessToken: string }).accessToken;
}

/** Saves `level` through the Project API with `If-Match` on the current revision; returns the new revision. */
export async function saveLevelThroughApi(
  origin: string,
  token: string,
  level: Record<string, unknown>,
): Promise<string> {
  const url = `${origin}/api/projects/${SANDBOX_PROJECT_ID}/documents/${SERVER_LEVEL_ID}`;
  const authorization = `Bearer ${token}`;
  const current = await fetch(url, { headers: { authorization } });
  await current.body?.cancel();
  const etag = current.headers.get("etag");
  if (current.status !== 200 || etag === null) {
    throw new Error(`GET ${SERVER_LEVEL_ID} answered ${current.status} (ETag ${etag})`);
  }
  const saved = await fetch(url, {
    method: "PUT",
    headers: { authorization, "if-match": etag, "content-type": "application/json" },
    body: JSON.stringify(level),
  });
  const text = await saved.text();
  if (saved.status !== 200) {
    throw new Error(`PUT ${SERVER_LEVEL_ID} answered ${saved.status}: ${text}`);
  }
  return (JSON.parse(text) as { revision: string }).revision;
}
