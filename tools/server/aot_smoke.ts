/**
 * `deno task server:smoke <binary>` (QA-11, M06 contract §16.4): the smoke test the CI `aot` job
 * runs against each Native AOT DevHost it publishes (`publish/ToyArtEngine.DevHost[.exe]`).
 *
 * 1. **Negative:** the binary started in `Production` without a signing key must exit non-zero
 *    within 20 s and name TAE8501 on stderr (S6: startup fails loudly, never half-configured).
 * 2. **Positive:** started with a random `TOYART__AUTH__SIGNINGKEY`, a temp working directory and
 *    `ASPNETCORE_URLS=http://127.0.0.1:<free port>`, `/healthz` answers 200 and `/readyz` 200 with
 *    the `database` check ready within 30 s; `GET /` returns the embedded `index.html` with the
 *    three security headers; `POST /api/auth/guest` returns 201; then, with that guest's Access
 *    Token, `/ws` answers `Hello` with `Welcome`, and a `QuickJoin` with `RoomJoined` and one
 *    `Snapshot` (M09 §15.3, `realtime_smoke.ts`: the source-generated MessagePack formatters work
 *    under Native AOT). Then the process is stopped.
 * 3. **HTTPS and admin port (M17 §17.2):** started with three Kestrel endpoints (HTTP, HTTPS from a
 *    PEM pair that `openssl` generates, and an admin port) plus an Admin API Key, `/healthz` answers
 *    200 over HTTPS and `/api/admin/status` answers 200 with the key on the admin port only
 *    (`https_admin_smoke.ts`).
 *
 * The URL is also passed as `--urls`, because a `Urls` key in an `appsettings.json` next to the
 * binary outranks `ASPNETCORE_URLS` in ASP.NET Core's configuration order; the command line
 * outranks both. Every run starts in a fresh temp directory, so no database lands in the checkout.
 *
 * Permissions: `--allow-run --allow-net --allow-read --allow-env --allow-write` (the temp working
 * directories and `openssl`).
 *
 * @module
 */

import {
  baseEnvironment,
  findFreePort,
  isReadyBody,
  MISSING_SIGNING_KEY,
  NEGATIVE_TIMEOUT_MS,
  parseSmokeArguments,
  randomSigningKey,
  READY_TIMEOUT_MS,
  securityHeaderProblems,
  SIGNING_KEY_VARIABLE,
  waitForHttp,
} from "./smoke_checks.ts";
import { runRealtimeSmoke } from "./realtime_smoke.ts";
import { runHttpsAdminSmoke } from "./https_admin_smoke.ts";
import {
  exitedEarly,
  outputOf,
  startServer,
  stopServer as stop,
  withOutput,
} from "./server_process.ts";

/** The absolute path of `binary` (the runs use another working directory). */
async function absoluteBinary(binary: string): Promise<string> {
  return await Deno.realPath(binary);
}

/** Step 1: Production without a signing key exits non-zero within 20 s with TAE8501 on stderr. */
export async function runNegativeSmoke(binary: string): Promise<void> {
  const cwd = await Deno.makeTempDir({ prefix: "toyart-smoke-negative-" });
  const url = `http://127.0.0.1:${findFreePort()}`;
  const env = {
    ...baseEnvironment(Deno.env.toObject()),
    ASPNETCORE_ENVIRONMENT: "Production",
    ASPNETCORE_URLS: url,
  };
  const server = startServer(await absoluteBinary(binary), cwd, env, ["--urls", url]);
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), NEGATIVE_TIMEOUT_MS);
    });
    const status = await Promise.race([server.process.status, timeout]);
    clearTimeout(timer);
    if (status === null) {
      throw new Error(
        `without ${SIGNING_KEY_VARIABLE} the server still ran after ${NEGATIVE_TIMEOUT_MS} ms` +
          outputOf(server),
      );
    }
    await server.drained.catch(() => {});
    if (status.code === 0) throw new Error(`the server exited with code 0${outputOf(server)}`);
    if (!server.stderr.join("").includes(MISSING_SIGNING_KEY)) {
      throw new Error(`stderr does not name ${MISSING_SIGNING_KEY}${outputOf(server)}`);
    }
  } finally {
    await stop(server);
    await Deno.remove(cwd, { recursive: true }).catch(() => {});
  }
}

/** Step 2: health, readiness, the embedded `index.html` with its headers, a guest sign-in and a Room over `/ws`. */
export async function runPositiveSmoke(binary: string): Promise<void> {
  const cwd = await Deno.makeTempDir({ prefix: "toyart-smoke-positive-" });
  const origin = `http://127.0.0.1:${findFreePort()}`;
  const env = {
    ...baseEnvironment(Deno.env.toObject()),
    [SIGNING_KEY_VARIABLE]: randomSigningKey(),
    ASPNETCORE_URLS: origin,
  };
  const server = startServer(await absoluteBinary(binary), cwd, env, ["--urls", origin]);
  try {
    const exited = exitedEarly(server);
    const ready = async () => {
      await waitForHttp(`${origin}/healthz`, async (response) => {
        await response.body?.cancel();
        return response.status === 200;
      }, { timeoutMs: READY_TIMEOUT_MS });
      await waitForHttp(`${origin}/readyz`, async (response) => {
        const body = await response.json().catch(() => null);
        return response.status === 200 && isReadyBody(body);
      }, { timeoutMs: READY_TIMEOUT_MS });
    };
    await Promise.race([ready(), exited]);
    await checkIndexHtml(origin);
    const accessToken = await checkGuestSignIn(origin);
    await runRealtimeSmoke(origin, accessToken);
  } catch (error) {
    throw withOutput(error, server);
  } finally {
    await stop(server);
    await Deno.remove(cwd, { recursive: true }).catch(() => {});
  }
}

/** `GET /` is the embedded client's `index.html` with CSP, nosniff and Referrer-Policy. */
async function checkIndexHtml(origin: string): Promise<void> {
  const response = await fetch(`${origin}/`, { headers: { accept: "text/html" } });
  const text = await response.text();
  if (response.status !== 200 || !/<html/i.test(text)) {
    throw new Error(`GET / answered ${response.status} without the embedded index.html`);
  }
  const problems = securityHeaderProblems(response.headers);
  if (problems.length > 0) throw new Error(`GET / headers: ${problems.join("; ")}`);
}

/** `POST /api/auth/guest` creates a guest Account (201); returns its Access Token. */
async function checkGuestSignIn(origin: string): Promise<string> {
  const response = await fetch(`${origin}/api/auth/guest`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  const text = await response.text();
  if (response.status !== 201) {
    throw new Error(`POST /api/auth/guest answered ${response.status}: ${text}`);
  }
  const accessToken = (JSON.parse(text) as { accessToken?: unknown }).accessToken;
  if (typeof accessToken !== "string" || accessToken.length === 0) {
    throw new Error("POST /api/auth/guest answered without an accessToken");
  }
  return accessToken;
}

async function main(args: readonly string[]): Promise<number> {
  let binary: string;
  try {
    binary = parseSmokeArguments(args).binary;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 2;
  }
  try {
    await runNegativeSmoke(binary);
    console.log(`server:smoke: the negative run failed with ${MISSING_SIGNING_KEY} as expected`);
    await runPositiveSmoke(binary);
    console.log(
      "server:smoke: the positive run passed (health, readiness, index.html, guest, realtime Room)",
    );
    await runHttpsAdminSmoke(await absoluteBinary(binary));
    console.log(
      "server:smoke: the HTTPS and admin port run passed (/healthz over HTTPS, admin status)",
    );
    return 0;
  } catch (error) {
    console.error(`server:smoke failed: ${error instanceof Error ? error.message : error}`);
    return 1;
  }
}

if (import.meta.main) Deno.exit(await main(Deno.args));
