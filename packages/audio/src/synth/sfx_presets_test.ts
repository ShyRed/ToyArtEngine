import { assert, assertEquals, assertStrictEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";
import { SfxPresetRegistry } from "./sfx_presets.ts";

Deno.test("the registry lists shipped presets and adds Game presets", () => {
  const presets = new SfxPresetRegistry();
  const shippedNames = Object.keys(SHIPPED_SFX_PRESETS).sort();
  assertEquals(presets.names(), shippedNames);
  assertStrictEquals(presets.names(), presets.names(), "the same array until a new name");
  assertEquals(presets.get("boing"), SHIPPED_SFX_PRESETS.boing);
  assertEquals(presets.get("missing"), null);
  assertEquals(presets.get("toString"), null, "no prototype keys");

  const defined: string[] = [];
  presets.onDefine((name) => defined.push(name));
  const boingTweak = { ...SHIPPED_SFX_PRESETS.boing, name: "boingTweak" };
  presets.define(boingTweak);
  assertEquals(presets.get("boingTweak"), boingTweak);
  assert(presets.names().includes("boingTweak"));
  assertEquals(presets.names().length, shippedNames.length + 1);
  presets.define({ ...boingTweak, doc: "again" });
  assertEquals(presets.names().length, shippedNames.length + 1, "replacing keeps one name");
  assertEquals(defined, ["boingTweak", "boingTweak"]);
  assert(presets.isShipped("boing") && !presets.isShipped("boingTweak"));
});

Deno.test("a shipped name fails with TAE9807; an invalid preset fails validation", () => {
  const presets = new SfxPresetRegistry();
  const clash = assertThrows(() => presets.define({ ...SHIPPED_SFX_PRESETS.pop }));
  assert(isToyArtError(clash, "TAE9807"), String(clash));
  assertThrows(() => presets.define({ ...SHIPPED_SFX_PRESETS.pop, name: "Bad Name" }));
  assertEquals(presets.get("Bad Name"), null);
});
