import { assert, assertEquals, assertStrictEquals, assertThrows } from "@std/assert";
import { coreErrors } from "../errors/core_errors.ts";
import { addLogSink, captureLogs, getLogger, type LogLevel, setLogLevel } from "./logger.ts";

/** Runs `fn` with the given levels and restores "*" to "info" (the default) afterwards. */
function withLevels(levels: Record<string, LogLevel>, fn: () => void): void {
  for (const [category, level] of Object.entries(levels)) setLogLevel(category, level);
  try {
    fn();
  } finally {
    for (const category of Object.keys(levels)) setLogLevel(category, "info");
  }
}

Deno.test("getLogger caches one logger per category", () => {
  assertStrictEquals(getLogger("loggerTestA"), getLogger("loggerTestA"));
  assertEquals(getLogger("loggerTestA").category, "loggerTestA");
});

Deno.test("records below the category level are dropped; '*' applies to the rest", () => {
  const capture = captureLogs();
  try {
    withLevels({ "*": "warn", loggerTestB: "debug" }, () => {
      getLogger("loggerTestB").debug("kept");
      getLogger("loggerTestC").info("dropped");
      getLogger("loggerTestC").warn("kept too");
    });
  } finally {
    capture.dispose();
  }
  assertEquals(capture.records.map((r) => [r.category, r.level, r.message]), [
    ["loggerTestB", "debug", "kept"],
    ["loggerTestC", "warn", "kept too"],
  ]);
});

Deno.test("enabled() reflects the level, and 'off' silences a category", () => {
  withLevels({ loggerTestD: "off" }, () => {
    const log = getLogger("loggerTestD");
    assertEquals(log.enabled("error"), false);
    const capture = captureLogs();
    log.error("nothing");
    capture.dispose();
    assertEquals(capture.records.length, 0);
  });
  withLevels({ loggerTestD: "info" }, () => {
    assertEquals(getLogger("loggerTestD").enabled("debug"), false);
    assertEquals(getLogger("loggerTestD").enabled("info"), true);
  });
});

Deno.test("data is passed through untouched and a ToyArtError logs its message, code and details", () => {
  const capture = captureLogs();
  const log = getLogger("loggerTestE");
  const data = { id: 3 };
  log.info("with data", data);
  const error = coreErrors.catchUpLimitReached({ dropped: 10, maxCatchUpTicks: 5 });
  log.warn(error);
  capture.dispose();
  const [info, warn] = capture.records;
  assertStrictEquals(info.data, data);
  assertEquals(info.code, undefined);
  assertEquals(warn.message, error.message);
  assertEquals(warn.code, "TAE1105");
  assertEquals(warn.data, { dropped: 10, maxCatchUpTicks: 5 });
  assert(typeof warn.time === "number");
});

Deno.test("sinks can be removed, and a throwing sink does not break logging", () => {
  const seen: string[] = [];
  const remove = addLogSink((record) => seen.push(record.message));
  const removeBroken = addLogSink(() => {
    throw new Error("broken sink");
  });
  const capture = captureLogs();
  const originalError = console.error;
  console.error = () => {};
  try {
    getLogger("loggerTestF").info("one");
  } finally {
    console.error = originalError;
    removeBroken();
  }
  remove();
  getLogger("loggerTestF").info("two");
  capture.dispose();
  assertEquals(seen, ["one"]);
  assertEquals(capture.records.map((r) => r.message), ["one", "two"]);
});

Deno.test("captureLogs keeps the console quiet until disposed", () => {
  const printed: string[] = [];
  const originalInfo = console.info;
  console.info = (text: string) => printed.push(text);
  try {
    const capture = captureLogs();
    getLogger("loggerTestG").info("captured");
    capture.dispose();
    capture.dispose(); // disposing twice is harmless
    getLogger("loggerTestG").info("printed");
  } finally {
    console.info = originalInfo;
  }
  assertEquals(printed, ["[loggerTestG] printed"]);
});

Deno.test("setLogLevel rejects unknown levels", () => {
  assertThrows(() => setLogLevel("x", "verbose" as LogLevel), TypeError);
});
