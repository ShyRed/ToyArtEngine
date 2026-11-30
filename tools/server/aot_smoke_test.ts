/**
 * `deno task server:smoke` (M06 contract §16.4, §16.5): argument parsing, the free-port probe, the
 * HTTP poll, the run environment and the `/readyz` and header checks, all with fakes (the unit test
 * task has no network permission; the CI `aot` job runs the real binary).
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import {
  baseEnvironment,
  findFreePort,
  isReadyBody,
  type ListenFunction,
  parseSmokeArguments,
  randomSigningKey,
  securityHeaderProblems,
  SIGNING_KEY_VARIABLE,
  waitForHttp,
} from "./smoke_checks.ts";

Deno.test("parseSmokeArguments takes exactly one binary path", () => {
  assertEquals(parseSmokeArguments(["publish/ToyArtEngine.DevHost"]), {
    binary: "publish/ToyArtEngine.DevHost",
  });
  assertThrows(() => parseSmokeArguments([]), Error, "usage: deno task server:smoke");
  assertThrows(() => parseSmokeArguments(["a", "b"]), Error, "usage");
  assertThrows(() => parseSmokeArguments(["--fast", "a"]), Error, "unknown option --fast");
  assertThrows(() => parseSmokeArguments(["  "]), Error, "usage");
});

Deno.test("findFreePort asks the OS for port 0 on 127.0.0.1 and closes the listener", () => {
  const calls: { hostname: string; port: number }[] = [];
  let closed = 0;
  const listen: ListenFunction = (options) => {
    calls.push(options);
    return {
      addr: { transport: "tcp", hostname: "127.0.0.1", port: 49152 },
      close: () => closed++,
    };
  };
  assertEquals(findFreePort(listen), 49152);
  assertEquals(calls, [{ hostname: "127.0.0.1", port: 0 }]);
  assertEquals(closed, 1);
});

Deno.test("findFreePort rejects a listener without a TCP port and still closes it", () => {
  let closed = 0;
  const listen: ListenFunction = () => ({
    addr: { transport: "tcp", hostname: "127.0.0.1", port: 0 },
    close: () => closed++,
  });
  assertThrows(() => findFreePort(listen), Error, "no TCP port");
  assertEquals(closed, 1);
});

Deno.test("waitForHttp retries network errors and wrong answers until accepted", async () => {
  const answers: (Response | Error)[] = [
    new TypeError("connection refused"),
    new Response("", { status: 503 }),
    new Response("", { status: 200 }),
  ];
  const fakeFetch = (() => {
    const next = answers.shift()!;
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  }) as typeof fetch;
  let slept = 0;
  const status = await waitForHttp("http://x/healthz", (r) => Promise.resolve(r.status === 200), {
    timeoutMs: 1_000,
    fetch: fakeFetch,
    sleep: () => Promise.resolve(void slept++),
  });
  assertEquals(status, 200);
  assertEquals(slept, 2);
});

Deno.test("waitForHttp gives up after the timeout and names the last answer", async () => {
  let clock = 0;
  const fakeFetch = (() => Promise.resolve(new Response("", { status: 503 }))) as typeof fetch;
  await assertRejects(
    () =>
      waitForHttp("http://x/readyz", () => Promise.resolve(false), {
        timeoutMs: 1_000,
        fetch: fakeFetch,
        now: () => clock,
        sleep: (ms) => Promise.resolve(void (clock += ms)),
      }),
    Error,
    "http://x/readyz was not ready within 1000 ms (last: status 503)",
  );
});

Deno.test("isReadyBody needs status ready and a ready database check", () => {
  assert(isReadyBody({ status: "ready", checks: [{ name: "database", ready: true }] }));
  assert(!isReadyBody({ status: "unready", checks: [{ name: "database", ready: false }] }));
  assert(!isReadyBody({ status: "ready", checks: [] }));
  assert(!isReadyBody(null));
  assert(!isReadyBody("ready"));
});

Deno.test("securityHeaderProblems names each missing security header", () => {
  const good = new Headers({
    "content-security-policy": "default-src 'self'; object-src 'none'",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
  });
  assertEquals(securityHeaderProblems(good), []);
  assertEquals(securityHeaderProblems(new Headers()).length, 3);
});

Deno.test("baseEnvironment drops any signing key and ASP.NET environment from the parent", () => {
  const env = baseEnvironment({
    PATH: "/bin",
    [SIGNING_KEY_VARIABLE]: "secret",
    toyart__auth__signingkey: "secret",
    ASPNETCORE_ENVIRONMENT: "Development",
    DOTNET_ENVIRONMENT: "Development",
    HOME: "/home/runner",
  });
  assertEquals(env, { PATH: "/bin", HOME: "/home/runner" });
});

Deno.test("randomSigningKey is base64 of 32 random bytes", () => {
  const key = randomSigningKey();
  assertEquals(atob(key).length, 32);
  assert(key !== randomSigningKey());
});
