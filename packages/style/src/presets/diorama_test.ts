import { assert, assertEquals, assertThrows } from "@std/assert";
import { MATERIAL_FAMILIES } from "../style_preset.ts";
import { validateStylePreset } from "../validate_style_preset.ts";
import { dioramaPreset } from "./diorama.ts";

const DIORAMA_MD = new URL("../../../../docs/art-style/diorama.md", import.meta.url);

/** Rows `| ... | \`slot\` | \`#RRGGBB\` | ... |` of a markdown table, as [slot, hex] pairs. */
function slotRows(markdown: string): [string, string][] {
  const rows: [string, string][] = [];
  for (const line of markdown.split("\n")) {
    const match = line.match(/^\|[^|]*\|\s*`([a-z][a-z0-9-]*)`\s*\|\s*`(#[0-9A-Fa-f]{6})`\s*\|/);
    if (match) rows.push([match[1], match[2]]);
  }
  return rows;
}

/** Rows `| \`token\` | \`#RRGGBB\` | ... |` (first column is the id). */
function tokenRows(markdown: string): [string, string][] {
  const rows: [string, string][] = [];
  for (const line of markdown.split("\n")) {
    const match = line.match(/^\|\s*`([a-z][a-z-]*)`\s*\|\s*`(#[0-9A-Fa-f]{6})`\s*\|/);
    if (match) rows.push([match[1], match[2]]);
  }
  return rows;
}

Deno.test("dioramaPreset validates, including the sections no M01 code reads", () => {
  assertEquals(validateStylePreset(dioramaPreset), dioramaPreset);
});

Deno.test("dioramaPreset is deeply frozen", () => {
  assert(Object.isFrozen(dioramaPreset));
  assert(Object.isFrozen(dioramaPreset.camera.follow));
  assert(Object.isFrozen(dioramaPreset.palette.slots));
  assert(Object.isFrozen(dioramaPreset.outline.targets));
  assertThrows(() => {
    (dioramaPreset.camera as { fovDeg: number }).fovDeg = 90;
  }, TypeError);
});

Deno.test("dioramaPreset camera matches the contract table", () => {
  assertEquals(dioramaPreset.camera, {
    projection: "perspective",
    pitchDeg: 52,
    yawDeg: 0,
    rollDeg: 0,
    fovDeg: 22,
    distance: 28,
    lookAhead: 1.2,
    follow: { stiffness: 120, damping: 20, mass: 1 },
    near: 1,
    far: 120,
    deadZone: { width: 1.0, depth: 0.6 },
    targetHeight: 0.5,
  });
});

Deno.test("dioramaPreset lighting matches the contract table", () => {
  const { lighting } = dioramaPreset;
  assertEquals(lighting.key, {
    color: "#FFF0D9",
    intensity: 2.2,
    elevationDeg: 55,
    azimuthDeg: 35,
    space: "camera",
  });
  assertEquals(lighting.hemisphere, { sky: "#CFE4FF", ground: "#E9D3B4", intensity: 1.0 });
  assertEquals(lighting.ambient, { color: "#F2E8FF", intensity: 0.15 });
  assertEquals(lighting.shadows, {
    enabled: true,
    strength: 0.45,
    minBrightness: 0.58,
    softnessTexels: 3,
    aoStrength: 0.65,
  });
  assertEquals(lighting.back, undefined);
});

Deno.test("dioramaPreset shading, rim and vinyl match the contract table", () => {
  assertEquals(dioramaPreset.shading, {
    mode: "soft",
    wrap: 0.3,
    specular: { threshold: 0.92, softness: 0.04, intensity: 0.25 },
    gradient: { top: 0.06, bottom: -0.1, hueShiftDeg: 8 },
  });
  assertEquals(dioramaPreset.shading.bands, undefined);
  assertEquals(dioramaPreset.rim, { power: 3.0, intensity: 0.35, color: "#EAF4FF" });
  const vinyl = dioramaPreset.materials.vinyl;
  assertEquals([vinyl.roughness, vinyl.metalness, vinyl.wrap], [0.4, 0, 0.25]);
});

Deno.test("dioramaPreset palette has the named colors of the contract table", () => {
  const { palette } = dioramaPreset;
  assertEquals(
    [palette.shadowTint, palette.aoTint, palette.sky, palette.horizon, palette.bounce, palette.ink],
    ["#5A5B9E", "#6B5A8E", "#CFE4FF", "#DCEAF8", "#E9D3B4", "#3B3552"],
  );
});

Deno.test("dioramaPreset palette has every slot of the diorama.md palette table", async () => {
  const markdown = await Deno.readTextFile(DIORAMA_MD);
  const section = markdown.slice(markdown.indexOf("## Palette"), markdown.indexOf("UI colors"));
  const rows = slotRows(section);
  assertEquals(rows.length, 39, "diorama.md palette table changed; update the preset");
  assertEquals(Object.entries(dioramaPreset.palette.slots), rows);
});

Deno.test("dioramaPreset UI colors match the diorama.md UI color table", async () => {
  const markdown = await Deno.readTextFile(DIORAMA_MD);
  const section = markdown.slice(
    markdown.indexOf("UI colors"),
    markdown.indexOf("### Readability"),
  );
  const rows = tokenRows(section);
  assertEquals(rows.length, 11);
  assertEquals(Object.entries(dioramaPreset.ui.colors), rows);
});

Deno.test("dioramaPreset materials: every family, mid roughness range and wrap of principles.md §5", () => {
  assertEquals(Object.keys(dioramaPreset.materials), [...MATERIAL_FAMILIES]);
  const expected: Record<string, [number, number | undefined]> = {
    vinyl: [0.4, 0.25], // diorama.md
    glossyPlastic: [0.25, 0.1],
    clay: [0.825, 0.4],
    felt: [0.95, 0.35],
    wood: [0.5, 0.1],
    ceramic: [0.225, 0.05],
    fabric: [0.9, 0.3],
    paper: [0.9, 0.2],
    gelWater: [0.08, undefined], // diorama.md
    collectible: [0.15, 0.05],
    emissive: [0.5, undefined],
  };
  for (const family of MATERIAL_FAMILIES) {
    const style = dioramaPreset.materials[family];
    assertEquals([style.roughness, style.wrap], expected[family], family);
    assertEquals(style.metalness, 0, family);
  }
});

Deno.test("dioramaPreset is plain JSON data", () => {
  assertEquals(JSON.parse(JSON.stringify(dioramaPreset)), dioramaPreset);
});
