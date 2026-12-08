/**
 * The DevHost of a soak run without `--url` (M18 contract §16.1): `dotnet run -c Release` on a
 * free port, in a temp folder with its own database, the sandbox content, a generated Admin API
 * Key and the soak configuration. Everything is configuration (environment variables); nothing
 * in the server exempts soak traffic in code (ADR 0122).
 *
 * @module
 */

import { findFreePort, waitForHttp } from "../server/smoke_checks.ts";

/** The repository root. */
const REPO_DIR = new URL("../../", import.meta.url);
/** `dotnet run -c Release` may restore and compile first. */
const HOST_START_TIMEOUT_MS = 300_000;
/** Guest sign-ins and requests per minute per IP during a soak (every bot shares 127.0.0.1). */
export const SOAK_AUTH_PER_IP_PER_MINUTE = 10_000;
/** Requests per minute per IP during a soak. */
export const SOAK_PER_IP_PER_MINUTE = 100_000;

/** The local path of a file: URL ("/D:/repo/" becomes "D:/repo/" on Windows). */
export function localPath(url: URL): string {
  return decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, "$1").replace(/\/$/, "");
}

/** What the soak DevHost needs to know. */
export interface SoakHostSettings {
  /** The temp folder (database, data root). */
  readonly root: string;
  /** The Content Folder served (the sandbox's). */
  readonly contentRoot: string;
  /** The generated Admin API Key (≥ 32 characters). */
  readonly adminKey: string;
  /** Seats the Open World Room needs (bots plus the browser session). */
  readonly players: number;
  /** True when a browser session opens the sandbox page through the DevHost (Vite started by the host). */
  readonly servePages: boolean;
  /** The repository root (where `deno task dev:vite` runs). */
  readonly repoRoot: string;
  /** Where Vite answers when `servePages` (default http://localhost:5173). */
  readonly viteUrl?: string;
}

/** The DevHost's environment for a soak (pure; `startSoakHost` adds the parent environment). */
export function soakHostEnvironment(settings: SoakHostSettings): Record<string, string> {
  const env: Record<string, string> = {
    ASPNETCORE_ENVIRONMENT: "Development",
    // Development logs at Debug; 64 bots would turn that into a benchmark of the console.
    Logging__LogLevel__Default: "Warning",
    TOYART__PROJECT__ID: "sandbox",
    TOYART__PROJECT__STORAGE: "files",
    TOYART__PROJECT__CONTENTROOT: settings.contentRoot,
    TOYART__STORAGE__DATABASEPATH: `${settings.root}/soak.db`,
    TOYART__STORAGE__DATAROOT: `${settings.root}/data`,
    TOYART__ADMIN__APIKEYS__0__NAME: "soak",
    TOYART__ADMIN__APIKEYS__0__KEY: settings.adminKey,
    TOYART__RATELIMITS__AUTHPERIPPERMINUTE: String(SOAK_AUTH_PER_IP_PER_MINUTE),
    TOYART__RATELIMITS__PERIPPERMINUTE: String(SOAK_PER_IP_PER_MINUTE),
    TOYART__DEV__VITEURL: settings.viteUrl ?? "http://localhost:5173",
  };
  if (settings.players > 64) env.TOYART__MAXPLAYERSPERWORLD = String(settings.players);
  if (settings.servePages) {
    env.TOYART__DEV__VITECOMMAND = "deno";
    env.TOYART__DEV__VITEARGUMENTS__0 = "task";
    env.TOYART__DEV__VITEARGUMENTS__1 = "dev:vite";
    env.TOYART__DEV__VITEWORKINGDIRECTORY = settings.repoRoot;
  }
  return env;
}

/** A 48-character hex Admin API Key. */
export function randomAdminKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The running soak DevHost. */
export interface SoakHost {
  readonly origin: string;
  readonly adminKey: string;
  /** Everything it printed so far. */
  readonly log: readonly string[];
  stop(): Promise<void>;
}

/** Starts the DevHost for a soak and waits for `/healthz`. */
export async function startSoakHost(
  options: { players: number; servePages: boolean },
): Promise<SoakHost> {
  const root = (await Deno.makeTempDir({ prefix: "toyart-soak-" })).replaceAll("\\", "/");
  const repoRoot = localPath(REPO_DIR);
  const adminKey = randomAdminKey();
  const origin = `http://127.0.0.1:${findFreePort()}`;
  const env = soakHostEnvironment({
    root,
    contentRoot: `${repoRoot}/apps/sandbox/content`,
    adminKey,
    players: options.players,
    servePages: options.servePages,
    repoRoot,
  });
  const child = new Deno.Command("dotnet", {
    args: [
      "run",
      "-c",
      "Release",
      "--no-launch-profile",
      "--project",
      `${repoRoot}/server/hosts/ToyArtEngine.DevHost`,
      "--",
      "--urls",
      origin,
    ],
    cwd: root,
    env,
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  }).spawn();
  const log: string[] = [];
  const reading = Promise.all([collect(child.stdout, log), collect(child.stderr, log)]);
  const stop = async () => {
    await killTree(child);
    await reading.catch(() => {});
    await Deno.remove(root, { recursive: true }).catch(() => {});
  };
  const exited = child.status.then((status) => {
    throw new Error(`the DevHost exited early (code ${status.code})`);
  });
  exited.catch(() => {});
  try {
    await Promise.race([
      waitForHttp(`${origin}/healthz`, async (response) => {
        await response.body?.cancel();
        return response.status === 200;
      }, { timeoutMs: HOST_START_TIMEOUT_MS, intervalMs: 500 }),
      exited,
    ]);
  } catch (error) {
    await stop();
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${reason}; DevHost output:\n${log.join("").slice(-4000)}`);
  }
  return { origin, adminKey, log, stop };
}

async function collect(stream: ReadableStream<Uint8Array>, into: string[]): Promise<void> {
  const decoder = new TextDecoder();
  for await (const chunk of stream) {
    into.push(decoder.decode(chunk, { stream: true }));
    if (into.length > 2000) into.splice(0, into.length - 1000); // A long soak keeps the tail only.
  }
}

/** Kills `child` and, on Windows, the DevHost process `dotnet run` started. */
async function killTree(child: Deno.ChildProcess): Promise<void> {
  if (Deno.build.os === "windows") {
    await new Deno.Command("taskkill", {
      args: ["/PID", String(child.pid), "/T", "/F"],
      stdout: "null",
      stderr: "null",
    }).output().catch(() => {});
  }
  try {
    child.kill("SIGTERM"); // dotnet run forwards SIGTERM to the app on Unix.
  } catch {
    // Already exited.
  }
  await child.status;
}
