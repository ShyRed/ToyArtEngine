import { assert, assertEquals, assertThrows } from "@std/assert";
import { MATERIAL_FAMILIES } from "../families.ts";
import { validateStylePreset } from "../validate_style_preset.ts";
import { dioramaPreset } from "./diorama.ts";

/** M02 CAMERA_RIG_DEFAULTS.sideScroller (the shipped presets carry these, M03 §3.4). */
const CAMERA_RIG_SIDE_SCROLLER = {
  fovDeg: 20,
  distance: 30,
  pitchDeg: 4,
  near: 1,
  far: 400,
  verticalOffset: 1.5,
  deadZoneHalfWidth: 0.75,
  lookAhead: 2.5,
  lookAheadBlendSeconds: 0.6,
  lookAheadReverseDelaySeconds: 0.25,
  groundFollowRate: 3,
  airWindowHeight: 2.5,
  airWindowBelow: 1,
  fallLookDownAfterSeconds: 1,
  fallLookDown: 2,
  fallLookDownSeconds: 0.4,
  boundsSoftStopSeconds: 0.5,
  follow: { stiffness: 120, damping: 20, mass: 1 },
};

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
    shakeScale: 1,
    sideScroller: { ...CAMERA_RIG_SIDE_SCROLLER },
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
    aoStrength: 0.55,
  });
  assertEquals(lighting.back, undefined);
  assertEquals(lighting.blobShadow, { opacity: 0.35, radiusScale: 0.6 });
});

Deno.test("dioramaPreset shading, rim and vinyl match the contract table", () => {
  assertEquals(dioramaPreset.shading, {
    mode: "soft",
    wrap: 0.3,
    specular: { threshold: 0.92, softness: 0.04, intensity: 0.25 },
    gradient: { top: 0.06, bottom: -0.1, hueShiftDeg: 8 },
    edgeHighlight: 0.04,
  });
  assertEquals(dioramaPreset.shading.bands, undefined);
  assertEquals(dioramaPreset.rim, {
    power: 3.0,
    intensity: 0.35,
    color: "rim",
    mask: [-0.2, 0.4],
    environmentScale: 0.3,
  });
  assertEquals(dioramaPreset.palette.slots.rim, "#EAF4FF");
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
  // M03 adds the "rim" slot (the M01 rim color, §3.4); every other slot is the doc table.
  const { rim: _rim, ...tableSlots } = dioramaPreset.palette.slots;
  assertEquals(Object.entries(tableSlots), rows);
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
    paintedMetal: [0.45, 0.1], // M03 §3.4 (TUNED)
    glassMarble: [0.08, 0.05], // M03 §3.4 (TUNED)
  };
  for (const family of MATERIAL_FAMILIES) {
    const style = dioramaPreset.materials[family];
    assertEquals([style.roughness, style.wrap], expected[family], family);
    assertEquals(style.metalness, family === "paintedMetal" ? 0.3 : 0, family);
  }
});

Deno.test("dioramaPreset is plain JSON data", () => {
  assertEquals(JSON.parse(JSON.stringify(dioramaPreset)), dioramaPreset);
});

Deno.test("dioramaPreset carries the M03 §3.4 rows", () => {
  const p = dioramaPreset;
  assertEquals(p.materials.vinyl.sheen?.lighten, 0.15);
  assertEquals(p.materials.emissive.emissive, { intensity: 2, pulsePeriodS: 2, pulseAmount: 0.15 });
  assertEquals(p.materials.ceramic.glazePooling, 1);
  assertEquals(p.materials.felt.microDetail, { recipe: "fuzz", scale: 0.002, strength: 1 });
  assertEquals(p.materials.glassMarble.microDetail, {
    recipe: "glints",
    scale: 0.015,
    strength: 0.6,
  });
  // Integration retune (§3.4): the gear's outline carries checklist item 6 on felt grass.
  assertEquals([p.outline.widthPx, p.outline.opacity], [2, 0.8]);
  assertEquals([p.outline.playerOpacity, p.outline.huePull], [0.9, 0.5]);
  assertEquals([p.post.grade.temperature, p.post.bloom.threshold], [0.04, 0.15]);
  assertEquals([p.post.grade.lift, p.post.grade.gain], ["#F4EEFF", "#FFF6E8"]);
  assertEquals(p.post.vignette.color, "ink");
  assertEquals(p.living.beatBop, { enabled: false, squash: 0.92, fallbackBpm: 110 });
  assertEquals(p.fog, {
    color: "horizon",
    near: 45,
    far: 120,
    maxOpacity: 0.35,
    heightDensity: 0,
    heightFalloff: 1,
    baseHeight: 0,
    skyAmount: 0.25, // M21 §4.4: the warm-afternoon Mood's light haze reaches the sky
  });
  // M21 §4.4 (TUNED): environment light and soft shafts of the warm-afternoon Mood.
  assertEquals(p.lighting.environment, { intensity: 0.8, reflection: 0.6 });
  assertEquals([p.shafts.strength, p.shafts.motes], [0.3, 0.2]);
  assertEquals(p.sky.zenith, "sky");
  assertEquals(p.sky.clouds, { coverage: 0, scale: 25, speed: 0.5, color: "cream" });
});

Deno.test("no TODO is left in the preset JSON", async () => {
  const text = await Deno.readTextFile(
    new URL("../../presets/diorama.style.json", import.meta.url),
  );
  assertEquals(text.includes("TODO"), false);
});
