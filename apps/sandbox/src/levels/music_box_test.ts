/**
 * The M15 music box headless (contract §12.1): `level.music-box` loads by Asset ID with the
 * meadow, village and shop Music Zones, the Kit Piece houses and the Player's listener; KeyM and
 * `musicBox.requestToggle()` open and close the panel (headless nothing mounts);
 * the stems score passes `validateMusicScore`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, type HeadlessGame } from "@toyart/engine";
import { validateMusicScore } from "@toyart/procgen/music";
import { sandboxProject } from "../../toyart.project.ts";
import { TOY_BAND_STEMS_SCORE } from "./toy_band_stems.ts";

async function startMusicBox(): Promise<HeadlessGame> {
  const game = createGame({ headless: true, project: sandboxProject, level: "level.music-box" });
  await game.start();
  return game;
}

Deno.test("level.music-box: three Music Zones, Kit Piece houses and a listening Player", async () => {
  const game = await startMusicBox();
  try {
    assertEquals(game.world.resource("level").current, "musicBox");
    const zones = game.world.query({ with: ["musicZone"] }).entities.map((entity) => ({
      kind: entity.musicZone.kind,
      music: entity.musicZone.music,
      area: entity.musicZone.area,
      intensity: entity.musicZone.intensity,
      priority: entity.musicZone.priority,
    }));
    assertEquals(
      zones.sort((a, b) => a.area.localeCompare(b.area) || a.kind.localeCompare(b.kind)),
      [
        { kind: "midi", music: "midi.shop-tune", area: "", intensity: -1, priority: 1 },
        { kind: "style", music: "cozy-village", area: "meadow", intensity: 0.2, priority: 0 },
        { kind: "style", music: "cozy-village", area: "village", intensity: 0.85, priority: 0 },
      ],
    );
    const houses = game.world.query({ with: ["kitGrid"] }).entities;
    assert(houses.length >= 3, `${houses.length} Kit Grids`);
    assert(houses.every((house) => house.kitGrid.kit === "kit.cottage"));
    assertEquals(game.world.query({ with: ["audioListener"] }).entities.length, 1);
  } finally {
    game.stop();
  }
});

Deno.test("KeyM and requestToggle() open and close the panel", async () => {
  const game = await startMusicBox();
  try {
    game.step(1);
    const box = game.world.resource("musicBox");
    assert(!box.panelOpen, "closed at the start");
    game.input.press("musicBoxPanel", { ticks: 1 });
    game.step(1);
    assert(box.panelOpen, "KeyM opens it");
    box.requestToggle();
    game.step(1);
    assert(!box.panelOpen, "requestToggle() closes it");
  } finally {
    game.stop();
  }
});

Deno.test("score.toy-band-stems is a valid Music Score: 4 stem layers, one 2-bar section at 120 BPM", () => {
  const score = validateMusicScore(TOY_BAND_STEMS_SCORE);
  assertEquals([score.bpm, score.beatsPerBar], [120, 4]);
  assertEquals(score.layers.map((layer) => [layer.name, layer.threshold]), [
    ["base", 0],
    ["rhythm", 0.2],
    ["melody", 0.4],
    ["sparkle", 0.6],
  ]);
  assertEquals(score.sections.map((section) => [section.name, section.bars]), [["A", 2]]);
});
