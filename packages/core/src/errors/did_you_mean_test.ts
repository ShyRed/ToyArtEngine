/**
 * Did-you-mean suggestions and the shared message suffix (DEV-11).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { didYouMean, formatDidYouMean, quoteList } from "./did_you_mean.ts";

Deno.test("didYouMean: closest names within edit distance 2, at most 3", () => {
  assertEquals(didYouMean("movr", ["mover", "move", "camera"]), ["mover", "move"]);
  assertEquals(didYouMean("zzzzzz", ["mover"]), []);
});

Deno.test("formatDidYouMean: sentence form for Why lines, inline form for problems, empty without candidates", () => {
  assertEquals(formatDidYouMean(["mover"]), ' Did you mean "mover"?');
  assertEquals(formatDidYouMean(["a", "b", "c"]), ' Did you mean "a", "b" or "c"?');
  assertEquals(formatDidYouMean(["speed"], "inline"), ' (did you mean "speed"?)');
  assertEquals(formatDidYouMean([]), "");
  assertEquals(formatDidYouMean(undefined, "inline"), "");
  assertEquals(quoteList(["a", "b"]), '"a" or "b"');
});
