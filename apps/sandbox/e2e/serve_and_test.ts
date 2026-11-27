/**
 * `deno task e2e`: build the sandbox, serve it with `vite preview` on port 4173 and run the
 * Playwright tests in `apps/sandbox/e2e/*.e2e.ts` (QA-03, §14.4 of the M01 contract).
 *
 * 1. Skipped (exit 0) unless `TOYART_E2E=1`, so `deno task ci` stays green on machines without
 *    Playwright browsers. CI sets `TOYART_E2E=1` on the Linux job after `deno task e2e:install`.
 * 2. `deno task build` with `VITE_TOYART_AUTOMATION=true`, so the production build honors
 *    `?automation=1` and `?debug=1` (owner decision, §8.5).
 * 3. `vite preview --port 4173 --strictPort`, then wait until it answers.
 * 4. `deno test -A` with every `*.e2e.ts` file listed explicitly (a directory argument would match
 *    none, because `deno test` only collects `*_test.ts` / `*.test.ts`).
 * 5. Stop the server and exit with the test run's code.
 *
 * The file name ends in `_test.ts`, so `deno test apps/` also loads it as a test module; everything
 * runs only when it is the main module (`deno run`), so loading it there does nothing.
 *
 * @module
 */

const PORT = 4173;
const BASE_URL = `http://localhost:${PORT}`;
/** How long the preview server may take to answer. */
const SERVER_TIMEOUT_MS = 30_000;

const repoRoot = new URL("../../../", import.meta.url);
const sandboxDir = new URL("../", import.meta.url);
const e2eDir = new URL("./", import.meta.url);

/** Run a deno subcommand to completion with inherited output; returns its exit code. */
async function deno(args: string[], cwd: URL, env: Record<string, string> = {}): Promise<number> {
  const { code } = await new Deno.Command(Deno.execPath(), {
    args,
    cwd,
    env,
    stdin: "null",
    stdout: "inherit",
    stderr: "inherit",
  }).output();
  return code;
}

/** Poll the server until it answers or the timeout passes. */
async function waitForServer(server: Deno.ChildProcess): Promise<void> {
  const exited = server.status.then((status) => status);
  const deadline = Date.now() + SERVER_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const status = await Promise.race([exited, delay(250).then(() => null)]);
    if (status !== null) throw new Error(`vite preview exited early (code ${status.code})`);
    try {
      const response = await fetch(BASE_URL);
      await response.body?.cancel();
      if (response.ok) return;
    } catch {
      // not listening yet
    }
  }
  throw new Error(`vite preview did not answer on ${BASE_URL} within ${SERVER_TIMEOUT_MS} ms`);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Every `*.e2e.ts` file in this folder, sorted, relative to the repository root. */
async function e2eFiles(): Promise<string[]> {
  const files: string[] = [];
  for await (const entry of Deno.readDir(e2eDir)) {
    if (entry.isFile && entry.name.endsWith(".e2e.ts")) {
      files.push(`apps/sandbox/e2e/${entry.name}`);
    }
  }
  return files.sort();
}

/** Steps 1 to 5; returns the exit code. */
async function main(): Promise<number> {
  if (Deno.env.get("TOYART_E2E") !== "1") {
    console.log("e2e skipped (set TOYART_E2E=1)");
    return 0;
  }
  const buildCode = await deno(["task", "build"], repoRoot, { VITE_TOYART_AUTOMATION: "true" });
  if (buildCode !== 0) {
    console.error(`e2e: deno task build failed (code ${buildCode})`);
    return buildCode;
  }

  const server = new Deno.Command(Deno.execPath(), {
    args: ["run", "-A", "npm:vite", "preview", "--port", String(PORT), "--strictPort"],
    cwd: sandboxDir,
    stdin: "null",
    stdout: "inherit",
    stderr: "inherit",
  }).spawn();

  let testCode = 1;
  try {
    await waitForServer(server);
    testCode = await deno(["test", "-A", ...await e2eFiles()], repoRoot, {
      TOYART_E2E_URL: BASE_URL,
    });
  } catch (error) {
    console.error(`e2e: ${error instanceof Error ? error.message : error}`);
  } finally {
    try {
      server.kill("SIGTERM");
    } catch {
      // already exited
    }
    await server.status;
  }
  return testCode;
}

if (import.meta.main) Deno.exit(await main());
