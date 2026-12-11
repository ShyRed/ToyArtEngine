/**
 * URL options (§8.3, §8.5 of the M01 contract): strict parsing, TAE9004 for invalid values, and the
 * owner-decision gating of `?debug`, `?automation` and `?luminanceGuard` (M18 §13.7).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, setLogLevel } from "@toyart/core";
import { parseUrlOptions } from "./url_options.ts";

const devTools = { allowDevTools: true };

Deno.test("valid options are parsed", () => {
  assertEquals(
    parseUrlOptions(
      "?renderer=webgl2&seed=4294967295&log=render:debug,*:warn&debug=0&automation=1",
      devTools,
    ),
    {
      renderer: "webgl2",
      seed: 4294967295,
      log: { render: "debug", "*": "warn" },
      debug: false,
      automation: true,
    },
  );
  assertEquals(parseUrlOptions("", devTools), {});
  assertEquals(parseUrlOptions("?unrelated=1&debug=1", devTools), { debug: true });
});

Deno.test("invalid values log TAE9004 and are ignored", () => {
  const logs = captureLogs();
  try {
    const result = parseUrlOptions(
      "?renderer=vulkan&seed=-1&log=render&debug=yes&automation=0",
      devTools,
    );
    assertEquals(result, {});
    const warnings = logs.records.filter((r) => r.code === "TAE9004");
    assertEquals(warnings.map((r) => (r.data as { option: string }).option), [
      "renderer",
      "seed",
      "log",
      "debug",
      "automation",
    ]);
    assert(warnings.every((r) => r.level === "warn"));
  } finally {
    logs.dispose();
  }
});

Deno.test("seeds must be uint32 written in digits", () => {
  const logs = captureLogs();
  try {
    for (const seed of ["4294967296", "1.5", "1e3", "0x10", " 7", ""]) {
      assertEquals(parseUrlOptions(`?seed=${encodeURIComponent(seed)}`, devTools), {}, seed);
    }
    assertEquals(parseUrlOptions("?seed=0", devTools), { seed: 0 });
  } finally {
    logs.dispose();
  }
});

Deno.test("?log rejects unknown levels and entries without a category", () => {
  const logs = captureLogs();
  try {
    assertEquals(parseUrlOptions("?log=render:loud", devTools), {});
    assertEquals(parseUrlOptions("?log=:debug", devTools), {});
    assertEquals(logs.records.filter((r) => r.code === "TAE9004").length, 2);
  } finally {
    logs.dispose();
  }
});

Deno.test("production builds without VITE_TOYART_AUTOMATION ignore ?debug and ?automation", () => {
  setLogLevel("engine", "debug");
  const logs = captureLogs();
  try {
    const result = parseUrlOptions("?debug=1&automation=1&renderer=webgpu&seed=3", {
      allowDevTools: false,
    });
    assertEquals(result, { renderer: "webgpu", seed: 3 });
    assertEquals(logs.records.filter((r) => r.code === "TAE9004"), [], "ignored, not invalid");
    assertEquals(
      logs.records.filter((r) => r.level === "debug" && r.message.includes("is ignored")).length,
      2,
    );
  } finally {
    logs.dispose();
    setLogLevel("engine", "info");
  }
});

Deno.test("?quality and ?style are parsed (M03 §12.2), also in production builds", () => {
  for (const settings of [devTools, { allowDevTools: false }]) {
    assertEquals(parseUrlOptions("?quality=medium&style=storybook", settings), {
      quality: "medium",
      style: "storybook",
    });
  }
  assertEquals(parseUrlOptions("?quality=auto", devTools), { quality: "auto" });
  assertEquals(parseUrlOptions("?quality=ultra", devTools), { quality: "ultra" }, "M21 §3.3");
  assertEquals(parseUrlOptions("?style=diorama:0.7,storybook:0.3", devTools), {
    style: { blend: { diorama: 0.7, storybook: 0.3 } },
  });
  assertEquals(parseUrlOptions("?style=myLook", devTools), { style: { blend: { myLook: 1 } } });
});

Deno.test("invalid ?quality and ?style values log TAE9004 and are ignored", () => {
  const logs = captureLogs();
  try {
    for (
      const query of [
        "?quality=extreme",
        "?style=",
        "?style=diorama:-1",
        "?style=diorama:abc",
        "?style=diorama:0,storybook:0",
        "?style=diorama:1,diorama:2",
        "?style=:1",
        "?style=dio rama",
      ]
    ) {
      assertEquals(parseUrlOptions(query, devTools), {}, query);
    }
    assertEquals(logs.records.filter((r) => r.code === "TAE9004").length, 8);
  } finally {
    logs.dispose();
  }
});

Deno.test("?frozen=<seconds> is parsed only where dev tools are allowed (M21 §16)", () => {
  const logs = captureLogs();
  try {
    assertEquals(parseUrlOptions("?frozen=12.5", devTools), { frozen: 12.5 });
    assertEquals(parseUrlOptions("?frozen=0", devTools), { frozen: 0 });
    assertEquals(parseUrlOptions("?frozen=-1", devTools), {});
    assertEquals(parseUrlOptions("?frozen=soon", devTools), {});
    assertEquals(logs.records.filter((r) => r.code === "TAE9004").length, 2);
    assertEquals(parseUrlOptions("?frozen=3", { allowDevTools: false }), {});
  } finally {
    logs.dispose();
  }
});

Deno.test("?nocache=1|0 is parsed in every build (M21 §11.3)", () => {
  const logs = captureLogs();
  try {
    assertEquals(parseUrlOptions("?nocache=1", { allowDevTools: false }), { nocache: true });
    assertEquals(parseUrlOptions("?nocache=0", devTools), { nocache: false });
    assertEquals(parseUrlOptions("?nocache=yes", devTools), {});
    assertEquals(logs.records.filter((r) => r.code === "TAE9004").length, 1);
  } finally {
    logs.dispose();
  }
});

Deno.test("?locale in every build; the Pseudo-locale qps only with dev tools (M22 §19.2)", () => {
  const logs = captureLogs();
  try {
    const release = { allowDevTools: false };
    assertEquals(parseUrlOptions("?locale=de", release), { locale: "de" });
    assertEquals(parseUrlOptions("?locale=de-AT", devTools), { locale: "de-AT" });
    assertEquals(parseUrlOptions("?locale=qps", devTools), { locale: "qps" });
    assertEquals(parseUrlOptions("?locale=qps", release), {});
    assertEquals(parseUrlOptions("?locale=German", devTools), {});
    assertEquals(logs.records.filter((r) => r.code === "TAE9004").length, 1);
  } finally {
    logs.dispose();
  }
});

Deno.test("?luminanceGuard=1|0 is parsed only where dev tools are allowed (M18 §13.7)", () => {
  setLogLevel("engine", "debug");
  const logs = captureLogs();
  try {
    assertEquals(parseUrlOptions("?luminanceGuard=0", devTools), { luminanceGuard: false });
    assertEquals(parseUrlOptions("?luminanceGuard=1", devTools), { luminanceGuard: true });
    assertEquals(parseUrlOptions("?luminanceGuard=off", devTools), {});
    assertEquals(logs.records.filter((r) => r.code === "TAE9004").length, 1, "off is invalid");
    assertEquals(
      parseUrlOptions("?luminanceGuard=0", { allowDevTools: false }),
      {},
      "a production build always keeps the guard",
    );
    assert(logs.records.some((r) => r.level === "debug" && r.message.includes("luminanceGuard")));
  } finally {
    logs.dispose();
    setLogLevel("engine", "info");
  }
});
