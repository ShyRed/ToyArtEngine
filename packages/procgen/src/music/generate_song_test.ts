import { assert, assertEquals, assertNotEquals, assertThrows } from "@std/assert";
import { generateSong } from "./generate_song.ts";
import { musicAreaSeed } from "./music_seeds.ts";
import type { MusicStyle } from "./music_types.ts";
import { validateMusicScore } from "./score_check.ts";
import { SHIPPED_MUSIC_STYLES } from "./shipped_styles.ts";
import { hashSongNotes } from "./song_hash.ts";
import { deriveSeed } from "../../../core/src/random/derive_seed.ts";

/**
 * `hashSongNotes(generateSong(style, 1))` per shipped style. These change only with a deliberate
 * change to the sequencer or a shipped style (§14.1).
 */
const PINNED_SEED_1: Readonly<Record<string, string>> = {
  "cozy-village": "bf859075",
  "bouncy-meadow": "2fbbab9f",
};

for (const style of Object.values(SHIPPED_MUSIC_STYLES)) {
  Deno.test(`${style.name}: the same seed gives the same song`, () => {
    for (const seed of [1, 2]) {
      const first = generateSong(style, seed);
      const second = generateSong(style, seed);
      assertEquals(second, first);
      assertEquals(hashSongNotes(second), hashSongNotes(first));
    }
  });

  Deno.test(`${style.name}: seed 1 matches its pinned hash`, () => {
    assertEquals(hashSongNotes(generateSong(style, 1)), PINNED_SEED_1[style.name]);
  });

  Deno.test(`${style.name}: different seeds give different songs`, () => {
    assertNotEquals(hashSongNotes(generateSong(style, 1)), hashSongNotes(generateSong(style, 2)));
  });

  Deno.test(`${style.name}: songs are valid Music Scores named after style and seed`, () => {
    const song = generateSong(style, 7);
    validateMusicScore(song);
    assertEquals(song.name, `style:${style.name}#7`);
    assertEquals([song.style, song.seed, song.start], [style.name, 7, "A"]);
  });

  Deno.test(`${style.name}: overrides replace a draw and keep the later ones`, () => {
    const plain = generateSong(style, 5);
    const faster = generateSong(style, 5, { bpm: 150 });
    assertEquals(faster.bpm, 150);
    assertEquals(hashSongNotes(faster), hashSongNotes(plain), "notes are in beats");
    assertEquals({ ...faster, bpm: plain.bpm }, plain);

    const otherKey = plain.key === "D" ? "Eb" : "D";
    const moved = generateSong(style, 5, { key: otherKey });
    assertEquals(moved.key, otherKey);
    assertEquals([moved.bpm, moved.scale], [plain.bpm, plain.scale]);
    assertEquals(moved.motif, plain.motif, "the Motif's degrees keep");
    assertEquals(moved.chords.A.length, plain.chords.A.length);

    const otherScale = plain.scale === "major" ? style.scales[1] : "major";
    const rescaled = generateSong(style, 5, { scale: otherScale });
    assertEquals([rescaled.bpm, rescaled.key, rescaled.scale], [plain.bpm, plain.key, otherScale]);
  });
}

Deno.test("a new area keeps tempo and key through overrides and varies the Motif", () => {
  const style = SHIPPED_MUSIC_STYLES["cozy-village"];
  const home = generateSong(style, musicAreaSeed(42, "village"));
  const motifs = new Set<string>();
  for (const area of ["meadow", "shop", "pond", "attic"]) {
    const song = generateSong(style, musicAreaSeed(42, area), { bpm: home.bpm, key: home.key });
    assertEquals([song.bpm, song.key], [home.bpm, home.key]);
    motifs.add(JSON.stringify(song.motif));
  }
  assert(motifs.size > 1, "areas vary the Motif");
});

Deno.test("musicAreaSeed is deriveSeed(worldSeed, 'musicArea', area)", () => {
  assertEquals(musicAreaSeed(42, "meadow"), deriveSeed(42, "musicArea", "meadow"));
  assertNotEquals(musicAreaSeed(42, "meadow"), musicAreaSeed(42, "shop"));
  assertNotEquals(musicAreaSeed(42, "meadow"), musicAreaSeed(43, "meadow"));
});

Deno.test("generateSong validates the style and the overrides (TAE7960)", () => {
  const style = SHIPPED_MUSIC_STYLES["bouncy-meadow"];
  const broken = { ...style, swing: 0.9 } as MusicStyle;
  const error = assertThrows(() => generateSong(broken, 1));
  assert(String(error).includes("TAE7960") && String(error).includes("swing"), String(error));
  const override = assertThrows(() => generateSong(style, 1, { bpm: 500 }));
  assert(String(override).includes("overrides.bpm"), String(override));
});

Deno.test("hashSongNotes covers every note field and ignores names and tempo", () => {
  const song = generateSong(SHIPPED_MUSIC_STYLES["cozy-village"], 3);
  const hash = hashSongNotes(song);
  assertEquals(hashSongNotes({ ...song, name: "other", bpm: 60 }), hash);
  const [section] = song.sections;
  const melody = section.notes!.melody;
  const nudged = [{ ...melody[0], nudgeMs: (melody[0].nudgeMs ?? 0) + 1 }, ...melody.slice(1)];
  const changed = {
    ...song,
    sections: [
      { ...section, notes: { ...section.notes, melody: nudged } },
      ...song.sections.slice(1),
    ],
  };
  assertNotEquals(hashSongNotes(changed), hash);
  assertEquals(hashSongNotes({ ...song, sections: [] }), "811c9dc5");
});
