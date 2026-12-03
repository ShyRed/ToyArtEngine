/**
 * `deno task dev --clients N` (DEV-22, M09 §12): argument parsing (TAE9708), the tab URLs and the
 * platform opener.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { ToolchainError } from "../toolchain/toolchain_errors.ts";
import { clientUrls, MAX_CLIENTS, openerCommand, parseDevArgs } from "./dev.ts";

Deno.test("parseDevArgs: no arguments, --clients N, --clients=N and DevHost arguments after --", () => {
  assertEquals(parseDevArgs([]), { clients: null, level: "platformerCourse", hostArgs: [] });
  assertEquals(parseDevArgs(["--clients", "2"]), {
    clients: 2,
    level: "platformerCourse",
    hostArgs: [],
  });
  assertEquals(parseDevArgs(["--clients=8"]), {
    clients: 8,
    level: "platformerCourse",
    hostArgs: [],
  });
  assertEquals(parseDevArgs(["--clients", "1", "--", "--urls", "http://localhost:5090"]), {
    clients: 1,
    level: "platformerCourse",
    hostArgs: ["--urls", "http://localhost:5090"],
  });
});

Deno.test("parseDevArgs: anything but a whole number from 1 to 8 is TAE9708", () => {
  for (
    const args of [
      ["--clients", "0"],
      ["--clients", String(MAX_CLIENTS + 1)],
      ["--clients", "two"],
      ["--clients", "1.5"],
      ["--clients"],
      ["--clients="],
      ["--client", "2"],
    ]
  ) {
    const error = assertThrows(() => parseDevArgs(args), ToolchainError);
    assertEquals(error.code, "TAE9708", JSON.stringify(args));
  }
  const error = assertThrows(() => parseDevArgs(["--clients", "9"]), ToolchainError);
  assert(error.message.includes("`--clients 9`"), error.message);
});

Deno.test("clientUrls: one tab-scoped guest URL per client on a Level with a Player Character", () => {
  assertEquals(clientUrls(2), [
    "http://localhost:5080/?level=platformerCourse#tab-guest",
    "http://localhost:5080/?level=platformerCourse#tab-guest",
  ]);
  assertEquals(clientUrls(1, "http://127.0.0.1:6000"), [
    "http://127.0.0.1:6000/?level=platformerCourse#tab-guest",
  ]);
});

Deno.test("parseDevArgs: --level X and --level=X pick the tabs' Level by name or Asset ID", () => {
  assertEquals(parseDevArgs(["--clients", "2", "--level", "openWorld"]), {
    clients: 2,
    level: "openWorld",
    hostArgs: [],
  });
  assertEquals(parseDevArgs(["--level=level.open-world", "--clients=1"]), {
    clients: 1,
    level: "level.open-world",
    hostArgs: [],
  });
  assertEquals(clientUrls(1, "http://localhost:5080", "openWorld"), [
    "http://localhost:5080/?level=openWorld#tab-guest",
  ]);
});

Deno.test("parseDevArgs: a missing or malformed --level is TAE9709", () => {
  for (
    const args of [
      ["--level"],
      ["--level="],
      ["--level", "open world"],
      ["--level", "1st"],
      ["--level", "level."],
      ["--level", "prefab.gear"],
      ["--level", "openWorld&x=1"],
    ]
  ) {
    const error = assertThrows(() => parseDevArgs(args), ToolchainError);
    assertEquals(error.code, "TAE9709", JSON.stringify(args));
  }
});

Deno.test("openerCommand: cmd /c start on Windows, open on macOS, xdg-open elsewhere", () => {
  const url = "http://localhost:5080/#tab-guest";
  assertEquals(openerCommand("windows", url), { command: "cmd", args: ["/c", "start", "", url] });
  assertEquals(openerCommand("darwin", url), { command: "open", args: [url] });
  assertEquals(openerCommand("linux", url), { command: "xdg-open", args: [url] });
});
