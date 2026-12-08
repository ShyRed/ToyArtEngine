/**
 * The four Look Target Levels (M21 contract §17.1, docs/art-style/look-targets.md) load headless
 * without warnings, each with its style and Lighting Mood, its camera rig and a hero: a Toy Figure
 * humanoid with the Level's Character Controller, Player input and the default Grass Bender.
 * Every viewpoint marker the visual manifest names exists in its Level, every colour the Level
 * names is a Palette Slot of its Style Preset, and the Impostor fade markers step the camera
 * through the `high` fade band.
 *
 * @module
 */

import { assert, assertEquals, assertExists } from "@std/assert";
import { captureLogs, createGame, type HeadlessGame, qualitySettings } from "@toyart/engine";
import { dioramaPreset, storybookPreset } from "@toyart/style";
import { readVisualManifest } from "../../../../tools/visual/visual_manifest.ts";
import { LOOK_LEVELS } from "../../e2e/look_levels.ts";
import { sandboxProject } from "../../toyart.project.ts";
import { sandboxDocumentLevels } from "./levels_by_name.ts";

const REPO_ROOT = new URL("../../../../", import.meta.url);

/** The §17.1 style of each Level: preset and Mood. */
const STYLES = {
  lookMeadow: { preset: "storybook", mood: "golden-backlight", mode: "platformer" },
  lookGlade: { preset: "diorama", mood: "misty-morning", mode: "thirdPerson" },
  lookVillage: { preset: "diorama", mood: "warm-afternoon", mode: "topDown" },
  lookDesert: { preset: "diorama", mood: "warm-afternoon", mode: "topDown" },
} as const;

/** The Level settings' camera rig for each rig of `LOOK_LEVELS`. */
const RIGS = { side: "sideScroller", follow: "follow", threeQuarter: "threeQuarter" } as const;

async function startLevel(assetId: string): Promise<HeadlessGame> {
  const game = createGame({ headless: true, project: sandboxProject, level: assetId });
  await game.start();
  return game;
}

async function levelDocument(file: string) {
  return JSON.parse(await Deno.readTextFile(new URL(file, REPO_ROOT)));
}

/** Every `color`/`colorSlot` string of a document (mesh, paperCutout, grassField). */
function colorsOf(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => colorsOf(item, out));
  else if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if ((key === "color" || key === "colorSlot") && typeof item === "string") out.add(item);
      else colorsOf(item, out);
    }
  }
  return out;
}

for (const look of LOOK_LEVELS) {
  Deno.test(`${look.name}: registered, styled and loads headless without warnings`, async () => {
    assertEquals(sandboxDocumentLevels[look.name], look.assetId);
    const document = await levelDocument(look.file);
    const style = STYLES[look.name];
    assertEquals(document.settings.cameraRig, RIGS[look.rig]);
    assertEquals(document.settings.style.blend, { [style.preset]: 1 });
    assertEquals(document.settings.style.overrides.mood, style.mood);
    const logs = captureLogs();
    try {
      const game = await startLevel(look.assetId);
      try {
        game.step(2);
        const hero = game.world.findByName("hero");
        assertExists(hero, "the hero");
        assertEquals(hero.toyFigure?.archetype, "humanoid");
        assertEquals(hero.toyFigure?.spec?.archetype, "humanoid");
        assertEquals(hero.characterController?.movement.mode, style.mode);
        assertExists(hero.playerInput);
        assertExists(hero.styleAnchor, "the hero drives the Style Zones");
        assertExists(hero.grassBender, "every Character bends grass");
        assertEquals(hero.model?.offset.position.y, -hero.characterController!.height / 2);
      } finally {
        game.stop();
      }
    } finally {
      logs.dispose();
    }
    const problems = logs.records.filter((entry) =>
      entry.level === "warn" || entry.level === "error"
    );
    assertEquals(problems.map((entry) => entry.message), []);
  });

  Deno.test(`${look.name}: every colour is a Palette Slot of its preset`, async () => {
    const document = await levelDocument(look.file);
    const preset = STYLES[look.name].preset === "storybook" ? storybookPreset : dioramaPreset;
    const slots = new Set(Object.keys(preset.palette.slots));
    for (const color of colorsOf(document.entities)) {
      assert(color.startsWith("#") || slots.has(color), `${color} is a ${preset.id} slot`);
    }
  });
}

Deno.test("every viewpoint of the visual manifest is a marker of its Level", async () => {
  const manifest = await readVisualManifest(
    new URL("apps/sandbox/baselines/manifest.json", REPO_ROOT),
  );
  const viewpoints = manifest.cases.filter((c) => c.viewpoint !== undefined);
  assert(viewpoints.length >= 7, "god rays, PCSS, mood blend and four Impostor fade steps");
  for (const visualCase of viewpoints) {
    const look = LOOK_LEVELS.find((level) => level.name === visualCase.level);
    assertExists(look, `${visualCase.id} is on a Look Target Level`);
    const document = await levelDocument(look.file);
    const marker = document.entities.find((entity: { name?: { value: string } }) =>
      entity.name?.value === visualCase.viewpoint
    );
    assertExists(marker, `${look.name} has the marker ${visualCase.viewpoint}`);
  }
});

Deno.test("lookGlade: the mood-blend marker stands in a 50 % warm-afternoon zone", async () => {
  const document = await levelDocument("apps/sandbox/content/levels/look-glade.level.json");
  const zone = document.entities.find((entity: { styleZone?: unknown }) => entity.styleZone);
  const marker = document.entities.find((entity: { name?: { value: string } }) =>
    entity.name?.value === "mood-blend-50"
  );
  assertEquals(zone.styleZone.style, "diorama");
  assertEquals(dioramaPreset.mood, "warm-afternoon");
  assertEquals([zone.styleZone.weight, zone.styleZone.falloff], [0.5, 0]);
  for (const axis of ["x", "y", "z"] as const) {
    const offset = Math.abs(marker.transform.position[axis] - zone.transform.position[axis]);
    assert(offset < zone.styleZone.size[axis] / 2, `inside the zone on ${axis}`);
  }
});

Deno.test("lookGlade: the Impostor fade markers step the camera through the high fade band", async () => {
  const document = await levelDocument("apps/sandbox/content/levels/look-glade.level.json");
  const high = qualitySettings("high");
  const startM = high.impostorDistanceM * high.drawDistanceScale;
  const grove = document.entities.filter((entity: { id: string }) => entity.id.startsWith("grove"));
  assert(grove.length >= 3, "a grove of Impostor trees");
  const groveZ = Math.max(
    ...grove.map((tree: { transform: { position: { z: number } } }) => tree.transform.position.z),
  );
  // The follow camera sits about 5.7 m behind the hero (6 m at 15° pitch, +z).
  const distances = [0, 1, 2, 3].map((step) => {
    const marker = document.entities.find((entity: { name?: { value: string } }) =>
      entity.name?.value === `impostor-fade-${step}`
    );
    return marker.transform.position.z + 5.7 - groveZ;
  });
  assert(distances[0] < startM + 0.5, `first step near the band start (${distances[0]} m)`);
  assert(distances[3] > startM + 3, `last step near the band end (${distances[3]} m)`);
  for (let i = 1; i < 4; i++) assert(distances[i] > distances[i - 1], "steps move away");
});
