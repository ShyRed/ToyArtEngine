import { assertEquals, assertThrows } from "@std/assert";
import { loadProbeUrl, parseLoadProbeArgs } from "./load_probe_args.ts";

Deno.test("probe:load defaults: the sandbox, its Look Targets, the budget's throttle, high", () => {
  assertEquals(parseLoadProbeArgs([]), {
    url: undefined,
    levels: [],
    throttleMbit: null,
    quality: "high",
  });
});

Deno.test("probe:load reads --url, repeated --level, --throttle-mbit and --quality", () => {
  assertEquals(
    parseLoadProbeArgs([
      "--url",
      "http://localhost:5000/",
      "--level",
      "level.meadow",
      "--level=level.garden",
      "--throttle-mbit=10",
      "--quality",
      "low",
    ]),
    {
      url: "http://localhost:5000/",
      levels: ["level.meadow", "level.garden"],
      throttleMbit: 10,
      quality: "low",
    },
  );
});

Deno.test("probe:load rejects unknown, malformed and missing values", () => {
  assertThrows(() => parseLoadProbeArgs(["--mobile"]), Error, "Unknown argument");
  assertThrows(() => parseLoadProbeArgs(["--url", "not a url"]));
  assertThrows(() => parseLoadProbeArgs(["--throttle-mbit", "0"]), Error, "positive");
  assertThrows(() => parseLoadProbeArgs(["--quality", "max"]), Error, "--quality");
  assertThrows(() => parseLoadProbeArgs(["--level"]), Error, "needs a value");
  assertThrows(() => parseLoadProbeArgs(["--url=http://a/", "--url=http://b/"]), Error, "more");
});

Deno.test("a cold open bypasses the Generation Cache; a warm open uses it", () => {
  const cold = new URL(
    loadProbeUrl("http://localhost:4173/?x=1", { level: "lookGlade", quality: "high", cold: true }),
  );
  assertEquals(Object.fromEntries(cold.searchParams), {
    x: "1",
    automation: "1",
    quality: "high",
    level: "lookGlade",
    nocache: "1",
  });
  const warm = new URL(
    loadProbeUrl("http://localhost:5000/?nocache=1", { level: null, quality: "low", cold: false }),
  );
  assertEquals(Object.fromEntries(warm.searchParams), { automation: "1", quality: "low" });
});
