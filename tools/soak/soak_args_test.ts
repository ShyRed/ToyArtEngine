import { assertEquals, assertThrows } from "@std/assert";
import { parseSoakArgs, SOAK_DEFAULTS, warmupSecondsOf } from "./soak_args.ts";
import { randomAdminKey, soakHostEnvironment } from "./soak_host.ts";

Deno.test("no arguments give the defaults of §16.1", () => {
  assertEquals(parseSoakArgs([]), SOAK_DEFAULTS);
  assertEquals(SOAK_DEFAULTS.bots, 64);
  assertEquals(SOAK_DEFAULTS.minutes, 30);
  assertEquals(SOAK_DEFAULTS.level, "level.open-world");
});

Deno.test("every flag is read, with a space or an equals sign", () => {
  assertEquals(
    parseSoakArgs([
      "--url",
      "http://127.0.0.1:5080/",
      "--bots=16",
      "--minutes",
      "2",
      "--level",
      "level.yard",
      "--latency=80",
      "--jitter",
      "10",
      "--loss",
      "0.5",
      "--browser",
      "mobile",
      "--seed",
      "42",
      "--report",
      "soak.json",
    ]),
    {
      url: "http://127.0.0.1:5080",
      bots: 16,
      minutes: 2,
      level: "level.yard",
      latencyMs: 80,
      jitterMs: 10,
      lossPercent: 0.5,
      browser: "mobile",
      seed: 42,
      report: "soak.json",
    },
  );
});

Deno.test("bad arguments throw naming the flag", () => {
  assertThrows(() => parseSoakArgs(["--bots", "0"]), Error, "--bots");
  assertThrows(() => parseSoakArgs(["--bots", "2.5"]), Error, "whole number");
  assertThrows(() => parseSoakArgs(["--loss", "101"]), Error, "--loss");
  assertThrows(() => parseSoakArgs(["--browser", "tablet"]), Error, "none, desktop or mobile");
  assertThrows(() => parseSoakArgs(["--url", "localhost:5080"]), Error, "http(s) origin");
  assertThrows(() => parseSoakArgs(["--minutes"]), Error, "needs a value");
  assertThrows(() => parseSoakArgs(["--fast"]), Error, 'unknown argument "--fast"');
});

Deno.test("the warm-up is 60 s, or half of a run shorter than two minutes", () => {
  assertEquals(warmupSecondsOf(30), 60);
  assertEquals(warmupSecondsOf(2), 60);
  assertEquals(warmupSecondsOf(1), 30);
});

Deno.test("the soak DevHost is configured through its environment only", () => {
  const env = soakHostEnvironment({
    root: "/tmp/soak",
    contentRoot: "/repo/apps/sandbox/content",
    adminKey: "k".repeat(48),
    players: 64,
    servePages: false,
    repoRoot: "/repo",
  });
  assertEquals(env.TOYART__ADMIN__APIKEYS__0__KEY, "k".repeat(48));
  assertEquals(env.TOYART__RATELIMITS__AUTHPERIPPERMINUTE, "10000");
  assertEquals(env.TOYART__STORAGE__DATABASEPATH, "/tmp/soak/soak.db");
  assertEquals(env.TOYART__PROJECT__CONTENTROOT, "/repo/apps/sandbox/content");
  assertEquals(env.TOYART__MAXPLAYERSPERWORLD, undefined);
  assertEquals(env.TOYART__DEV__VITECOMMAND, undefined);

  const withBrowser = soakHostEnvironment({
    root: "/tmp/soak",
    contentRoot: "/c",
    adminKey: "k",
    players: 65,
    servePages: true,
    repoRoot: "/repo",
  });
  assertEquals(withBrowser.TOYART__MAXPLAYERSPERWORLD, "65");
  assertEquals(withBrowser.TOYART__DEV__VITECOMMAND, "deno");
  assertEquals(withBrowser.TOYART__DEV__VITEWORKINGDIRECTORY, "/repo");
});

Deno.test("a generated Admin API Key is 48 hex characters and new each time", () => {
  const key = randomAdminKey();
  assertEquals(/^[0-9a-f]{48}$/.test(key), true);
  assertEquals(key === randomAdminKey(), false);
});
