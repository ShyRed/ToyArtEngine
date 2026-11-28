/**
 * Quiet encoder output (M04 §11.3): console.log/info are captured during an encode and restored
 * afterwards, also on failure; a failed encode is TAE7104 carrying the captured output.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { isToyArtError, ToyArtError } from "@toyart/core";
import { quietEncode, withQuietStdout } from "./quiet_stdout.ts";

Deno.test("withQuietStdout captures log and info and restores them", async () => {
  const log = console.log;
  const info = console.info;
  const { result, output } = await withQuietStdout(() => {
    console.log("basis", 1);
    console.info("done");
    return Promise.resolve(42);
  });
  assertEquals(result, 42);
  assertEquals(output, "basis 1\ndone");
  assertEquals(console.log, log);
  assertEquals(console.info, info);
});

Deno.test("a failing encode is TAE7104 with the captured output, and the console is restored", async () => {
  const log = console.log;
  const error = await assertRejects(
    () =>
      quietEncode("felt.png", "ktx2 etc1s", () => {
        console.log("encoder says hi");
        return Promise.reject(new Error("out of memory"));
      }),
    ToyArtError,
  );
  assert(isToyArtError(error, "TAE7104"));
  assert(error.what.includes("felt.png") && error.what.includes("ktx2 etc1s"), error.what);
  assert(error.why.includes("encoder says hi") && error.why.includes("out of memory"), error.why);
  assert(error.cause instanceof Error);
  assertEquals(console.log, log);
});
