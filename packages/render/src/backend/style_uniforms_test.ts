/**
 * Style uniforms (M03 contract §6.6, invariants U2 and U11): every `uniform:` binding maps to
 * exactly one shared uniform; upload interpolates by the Frame alpha (shortest path for angles) and
 * is a no-op when nothing changed; render code reads `style.vector[` only where U2 allows it, and
 * never reads `style.preset` per Frame (§16.6).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { oklabToLinearSrgb, styleChannel, type StyleState } from "@toyart/style";
import { styleFixture } from "../materials/style_state_fixture.ts";
import { STYLE_BINDINGS } from "../materials/style_bindings.ts";
import { sharedUniformFor, StyleUniforms } from "./style_uniforms.ts";
import { recordingThree } from "./three_stand_in.ts";
import type { Color } from "./three_types.ts";

/** A mutable stand-in for the `style` Resource with real Diorama and Storybook vectors. */
function fakeStyle() {
  const diorama = styleFixture("diorama").style;
  const storybook = styleFixture("storybook").style;
  const palette = diorama.paletteVector;
  const style = {
    version: 1,
    layoutVersion: 1,
    vector: diorama.vector.slice(),
    previousVector: diorama.vector.slice(),
    paletteVector: {
      values: palette.values.slice(),
      previous: palette.values.slice(),
      slotCount: palette.slotCount,
      indexOf: (slot: string) => palette.indexOf(slot),
    },
  };
  return { style, asState: style as unknown as StyleState, diorama, storybook };
}

function setup() {
  const { three } = recordingThree();
  return new StyleUniforms(three);
}

Deno.test("every uniform: binding maps to one shared uniform, and each uniform has one channel", () => {
  const uniforms = setup();
  const bound = new Map<unknown, string>();
  for (const binding of STYLE_BINDINGS) {
    if (!binding.target.startsWith("uniform:")) continue;
    const uniform = sharedUniformFor(uniforms.shared, binding.target);
    assert(uniform !== undefined, `${binding.channel} -> ${binding.target}`);
    assertEquals(bound.get(uniform), undefined, `${binding.target} bound twice`);
    bound.set(uniform, binding.channel);
  }
  const shared = uniforms.shared as unknown as Record<string, unknown>;
  for (const [name, member] of Object.entries(shared)) {
    if (name === "group" || name === "tickTime") continue;
    const members = Array.isArray(member) ? member : [member];
    for (const uniform of members) assert(bound.has(uniform), `shared uniform ${name} unbound`);
  }
});

Deno.test("upload writes the interpolated values; shadow tint is normalized to its brightest channel", () => {
  const uniforms = setup();
  const { style, asState, storybook } = fakeStyle();
  style.vector.set(storybook.vector);
  style.version++;
  uniforms.upload(asState, 0.5);
  const toonMix = styleChannel("shading.mode=toon");
  assertAlmostEquals(uniforms.frameVector[toonMix], 0.5, 1e-12);
  assertAlmostEquals(uniforms.shared.toonMix.value, 0.5, 1e-12);
  const tint = uniforms.shared.shadowTint.value as Color;
  assertAlmostEquals(Math.max(tint.r, tint.g, tint.b), 1, 1e-9);
  uniforms.upload(asState, 1);
  assertEquals(uniforms.shared.toonMix.value, 1);
  const rim = styleChannel("rim.color");
  const expected = oklabToLinearSrgb(
    style.vector[rim],
    style.vector[rim + 1],
    style.vector[rim + 2],
    [0, 0, 0],
  );
  const rimColor = uniforms.shared.rimColor.value as Color;
  assertAlmostEquals(rimColor.r, Math.max(expected[0], 0), 1e-9);
});

Deno.test("angle channels take the shortest path: 350° → 10° passes 0°", () => {
  const uniforms = setup();
  const { style, asState } = fakeStyle();
  const azimuth = styleChannel("lighting.key.azimuthDeg");
  style.previousVector[azimuth] = 350;
  style.vector[azimuth] = 10;
  style.version++;
  uniforms.upload(asState, 0.5);
  assertAlmostEquals(((uniforms.frameVector[azimuth] % 360) + 360) % 360, 0, 1e-9);
  uniforms.upload(asState, 0.25);
  assertAlmostEquals(uniforms.frameVector[azimuth], 355, 1e-9);
});

Deno.test("upload is a no-op when version, alpha and the previous vectors are unchanged", () => {
  const uniforms = setup();
  const { style, asState, storybook } = fakeStyle();
  uniforms.upload(asState, 0.3);
  const settled = uniforms.revision;
  uniforms.upload(asState, 0.3);
  uniforms.upload(asState, 0.9);
  assertEquals(uniforms.revision, settled, "settled style: alpha does not matter");

  // A transition Tick: previous differs from current, so every new alpha re-uploads.
  style.vector.set(storybook.vector);
  style.version++;
  uniforms.upload(asState, 0.3);
  uniforms.upload(asState, 0.3);
  assertEquals(uniforms.revision, settled + 1);
  uniforms.upload(asState, 0.6);
  assertEquals(uniforms.revision, settled + 2);

  // Next Tick without a vector change (no version bump): previous caught up, values move again.
  style.previousVector.set(style.vector);
  uniforms.upload(asState, 0.6);
  assertEquals(uniforms.revision, settled + 3);
  uniforms.upload(asState, 0.1);
  assertEquals(uniforms.revision, settled + 3, "settled again");
});

Deno.test("the Frame palette is the lerp of the Palette Vector's previous and values", () => {
  const uniforms = setup();
  const { style, asState } = fakeStyle();
  style.paletteVector.previous[0] = 0.2;
  style.paletteVector.values[0] = 0.6;
  style.version++;
  uniforms.upload(asState, 0.25);
  assertAlmostEquals(uniforms.framePalette[0], 0.3, 1e-12);
});

Deno.test("tick time is a shared uniform written only when it changes", () => {
  const uniforms = setup();
  uniforms.shared.group.needsUpdate = false;
  uniforms.setTickTime(0);
  assertEquals(uniforms.shared.group.needsUpdate, false);
  uniforms.setTickTime(1.5);
  assertEquals(uniforms.shared.tickTime.value, 1.5);
  assertEquals(uniforms.shared.group.needsUpdate, true);
});

/** Non-comment lines of the TypeScript files under `dir` (tests and benches excluded). */
async function sourceLines(dir: URL): Promise<{ file: string; line: string }[]> {
  const out: { file: string; line: string }[] = [];
  for await (const entry of Deno.readDir(dir)) {
    const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
    if (entry.isDirectory) out.push(...await sourceLines(url));
    else if (
      entry.name.endsWith(".ts") && !entry.name.endsWith("_test.ts") &&
      !entry.name.endsWith("_bench.ts")
    ) {
      for (const line of (await Deno.readTextFile(url)).split("\n")) {
        const trimmed = line.trim();
        if (trimmed.startsWith("*") || trimmed.startsWith("//") || trimmed.startsWith("/*")) {
          continue;
        }
        out.push({ file: url.pathname, line });
      }
    }
  }
  return out;
}

Deno.test("U2: only the binding owners index style.vector directly", async () => {
  const allowed = [
    /backend\/style_uniforms\.ts$/,
    /_params\.ts$/,
    /camera\/active_camera\.ts$/,
    /backend\/camera_rig[\w_]*\.ts$/,
    /backend\/rigs\//,
    /backend\/lighting_rig\.ts$/,
  ];
  const lines = await sourceLines(new URL("../", import.meta.url));
  const offenders = lines
    .filter(({ line }) => /\bstyle\.vector\[/.test(line))
    .filter(({ file }) => !allowed.some((pattern) => pattern.test(file)));
  assertEquals(offenders, []);
});

Deno.test("§16.6: render, feel and engine glue never read style.preset per Frame or Tick", async () => {
  const dirs = [
    new URL("./", import.meta.url),
    new URL("../camera/", import.meta.url),
    new URL("../../../animation/src/feel/", import.meta.url),
    new URL("../../../engine/src/glue/", import.meta.url),
  ];
  const offenders: { file: string; line: string }[] = [];
  for (const dir of dirs) {
    for (const entry of await sourceLines(dir)) {
      if (/\b(style|styleState)\.preset\b|resource\("style"\)\.preset/.test(entry.line)) {
        offenders.push(entry);
      }
    }
  }
  assertEquals(offenders, []);
});
