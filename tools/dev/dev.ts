/**
 * `deno task dev [--clients N] [--level X]` (DEV-07, DEV-22, M09 §12, M13 §17): starts the DevHost as before
 * (`dotnet run --project server/hosts/ToyArtEngine.DevHost`, standard streams inherited; the DevHost
 * starts the sandbox's Vite dev server itself and proxies it). With `--clients N` (1..8, otherwise
 * TAE9708 and exit 1) it waits for `http://localhost:5080/readyz` (at most 180 s) and opens N
 * browser tabs at `http://localhost:5080/?level=platformerCourse#tab-guest`, 750 ms apart, with the platform's opener
 * (`cmd /c start ""` on Windows, `open` on macOS, `xdg-open` elsewhere). Each tab signs in as its
 * own guest and quick joins the platformer course, a Level with a Player Character, so all of them
 * share one Room and each sees the others move. `--level X` opens another sandbox Level instead, by
 * name or Asset ID (`--level openWorld` for the M13 Open World; otherwise TAE9709 and exit 1).
 *
 * Ctrl+C (SIGINT, and SIGBREAK on Windows) stops the DevHost with its child processes (Vite); the
 * task exits with the DevHost's exit code.
 *
 * The parts worth testing are pure functions (`parseDevArgs`, `clientUrls`, `openerCommand`) in
 * `dev_test.ts`.
 *
 * Usage: `deno run --allow-run --allow-net=localhost --allow-env tools/dev/dev.ts [--clients N]
 * [--level X] [-- <DevHost arguments>]`
 *
 * @module
 */

import { ToolchainError, toolchainErrors } from "../toolchain/toolchain_errors.ts";

/** The DevHost's origin in Development (DEV-07). */
export const DEV_HOST_ORIGIN = "http://localhost:5080";
/** Longest wait for `/readyz` before the tabs open (TUNED, §12). */
export const READY_TIMEOUT_MS = 180_000;
/** Pause between two tabs (TUNED, §12). */
export const TAB_INTERVAL_MS = 750;
/** The most tabs `--clients` opens: a Room's default seat count (NET-16). */
export const MAX_CLIENTS = 8;

/** What the command line asks for. */
export interface DevArgs {
  /** Number of browser tabs to open, or null without `--clients`. */
  readonly clients: number | null;
  /** The Level the tabs open (`--level`, default {@link CLIENTS_LEVEL}). */
  readonly level: string;
  /** Arguments after `--`, passed to the DevHost. */
  readonly hostArgs: readonly string[];
}

/** A sandbox Level name (`openWorld`) or a Level Asset ID (`level.open-world`). */
const LEVEL_VALUE = /^(?:[A-Za-z][A-Za-z0-9]*|level\.[a-z0-9]+(?:[-.][a-z0-9]+)*)$/;

/**
 * Parses `--clients N` / `--clients=N`, `--level X` / `--level=X` (M13 §17) and passes everything
 * after `--` to the DevHost. A client count that is not a whole number from 1 to
 * {@link MAX_CLIENTS}, a missing value and any other argument throw TAE9708 (the value given, or
 * the unknown argument); a Level that is neither a Level name nor a `level.*` Asset ID throws
 * TAE9709.
 */
export function parseDevArgs(args: readonly string[]): DevArgs {
  let clients: number | null = null;
  let level = CLIENTS_LEVEL;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--") return { clients, level, hostArgs: args.slice(index + 1) };
    if (arg === "--level" || arg.startsWith("--level=")) {
      const value = arg === "--level" ? args[++index] ?? "" : arg.slice("--level=".length);
      if (!LEVEL_VALUE.test(value)) throw toolchainErrors.invalidDevLevel({ value });
      level = value;
      continue;
    }
    let value: string | undefined;
    if (arg === "--clients") value = args[++index] ?? "";
    else if (arg.startsWith("--clients=")) value = arg.slice("--clients=".length);
    else throw toolchainErrors.invalidClientCount({ value: arg });
    if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > MAX_CLIENTS) {
      throw toolchainErrors.invalidClientCount({ value });
    }
    clients = Number(value);
  }
  return { clients, level, hostArgs: [] };
}

/**
 * The default Level the tabs open: the sandbox's start Level (`hello`) has no Player Character,
 * so tabs on it would share a Room with nothing to see moving.
 */
export const CLIENTS_LEVEL = "platformerCourse";

/** The N tab URLs: every tab is its own tab-scoped guest on `level` (§12, M13 §17). */
export function clientUrls(
  count: number,
  origin: string = DEV_HOST_ORIGIN,
  level: string = CLIENTS_LEVEL,
): string[] {
  return Array.from({ length: count }, () => `${origin}/?level=${level}#tab-guest`);
}

/** The command that opens `url` in the default browser on `os`. */
export function openerCommand(os: typeof Deno.build.os, url: string): {
  readonly command: string;
  readonly args: readonly string[];
} {
  // `start` treats its first quoted argument as the window title, hence the empty one.
  if (os === "windows") return { command: "cmd", args: ["/c", "start", "", url] };
  if (os === "darwin") return { command: "open", args: [url] };
  return { command: "xdg-open", args: [url] };
}

/** Waits until `url` answers 200 or `timeoutMs` passes; false on a timeout. */
async function waitUntilReady(url: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      await response.body?.cancel();
      if (response.status === 200) return true;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}

/** Opens the tabs one by one, {@link TAB_INTERVAL_MS} apart. */
async function openTabs(urls: readonly string[]): Promise<void> {
  for (const [index, url] of urls.entries()) {
    if (index > 0) await new Promise((resolve) => setTimeout(resolve, TAB_INTERVAL_MS));
    const { command, args } = openerCommand(Deno.build.os, url);
    const { success } = await new Deno.Command(command, {
      args: [...args],
      stdin: "null",
      stdout: "null",
      stderr: "null",
    }).output().catch(() => ({ success: false }));
    if (!success) console.warn(`dev: could not open ${url}; open it yourself.`);
  }
}

/** Stops the DevHost and its children (Vite): the whole tree on Windows, SIGTERM elsewhere. */
async function stopTree(child: Deno.ChildProcess): Promise<void> {
  if (Deno.build.os === "windows") {
    await new Deno.Command("taskkill", {
      args: ["/PID", String(child.pid), "/T", "/F"],
      stdout: "null",
      stderr: "null",
    }).output().catch(() => {});
    return;
  }
  try {
    child.kill("SIGTERM"); // dotnet run forwards it to the DevHost, which stops Vite
  } catch {
    // already exited
  }
}

/** Runs the task; returns the exit code. */
async function main(args: readonly string[]): Promise<number> {
  let parsed: DevArgs;
  try {
    parsed = parseDevArgs(args);
  } catch (error) {
    if (error instanceof ToolchainError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
  const child = new Deno.Command("dotnet", {
    args: ["run", "--project", "server/hosts/ToyArtEngine.DevHost", ...parsed.hostArgs],
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  }).spawn();
  const signals: Deno.Signal[] = Deno.build.os === "windows"
    ? ["SIGINT", "SIGBREAK"]
    : ["SIGINT", "SIGTERM"];
  const onSignal = () => void stopTree(child);
  for (const signal of signals) Deno.addSignalListener(signal, onSignal);
  if (parsed.clients !== null) {
    const clients = parsed.clients;
    void (async () => {
      const ready = await Promise.race([
        waitUntilReady(`${DEV_HOST_ORIGIN}/readyz`, READY_TIMEOUT_MS),
        child.status.then(() => false),
      ]);
      if (ready) await openTabs(clientUrls(clients, DEV_HOST_ORIGIN, parsed.level));
      else console.warn(`dev: ${DEV_HOST_ORIGIN}/readyz did not answer; no tabs were opened.`);
    })();
  }
  const status = await child.status;
  for (const signal of signals) Deno.removeSignalListener(signal, onSignal);
  return status.code;
}

if (import.meta.main) Deno.exit(await main(Deno.args));
