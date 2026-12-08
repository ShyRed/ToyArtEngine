/**
 * The MIDI import (M15 §8.1, §14.2): the header check and its TAE7115 cases, byte-for-byte copies
 * with a sidecar and aliases, `.midi` sources, a second run that changes nothing, and sidecars that
 * carry import settings or another type's ID.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { sha256 } from "./content_files.ts";
import { importMidi, MIDI_MAX_BYTES, MidiHeaderError, readMidiHeader } from "./import_midi.ts";
import { importProject } from "./import_project.ts";
import { REPOSITORY_ROOT } from "./projects.ts";
import { createFixtureProject, removeFixture } from "./test_fixtures.ts";
import { encodeMidi } from "./toys/midi_encode.ts";

const OPTIONS = { check: false, migrate: false, schemasRoot: REPOSITORY_ROOT };

/** A valid one-track tune: three rising notes at 96 ticks per quarter note. */
const TUNE = encodeMidi({
  format: 0,
  ppq: 96,
  tempos: [{ tick: 0, bpm: 110 }],
  tracks: [{
    channel: 0,
    program: 10,
    notes: [
      { tick: 0, durationTicks: 96, note: 67, velocity: 90 },
      { tick: 96, durationTicks: 96, note: 71, velocity: 80 },
      { tick: 192, durationTicks: 192, note: 74, velocity: 85 },
    ],
  }],
});

/** `TUNE` with the header words patched: offset 4 length, 8 format, 10 tracks, 12 division. */
function patched(offset: number, value: number, size: 2 | 4 = 2): Uint8Array {
  const bytes = TUNE.slice();
  const view = new DataView(bytes.buffer);
  if (size === 2) view.setUint16(offset, value);
  else view.setUint32(offset, value);
  return bytes;
}

/** The reason readMidiHeader gives for `bytes`. */
function reason(bytes: Uint8Array): string {
  return assertThrows(() => readMidiHeader(bytes), MidiHeaderError).message;
}

Deno.test("readMidiHeader accepts a format 0 file and reads format, tracks and division", () => {
  assertEquals(readMidiHeader(TUNE), { format: 0, tracks: 1, ppq: 96, trackChunks: 1 });
});

Deno.test("readMidiHeader: every unsupported or broken header has a reason", () => {
  assert(reason(new Uint8Array(0)).includes("MThd"));
  assert(reason(new TextEncoder().encode("RIFF0000WAVEfmt ")).includes("MThd"));
  assert(reason(patched(4, 8, 4)).includes("8 bytes long"));
  assert(reason(patched(8, 2)).includes("format 2"));
  assert(reason(patched(12, 0xe728)).includes("SMPTE"));
  assert(reason(patched(12, 0)).includes("division"));
  assert(reason(patched(10, 0)).includes("no tracks"));
  assert(reason(TUNE.subarray(0, 14)).includes("MTrk"));
  assert(reason(TUNE.subarray(0, TUNE.length - 1)).includes("truncated"));
  assert(reason(TUNE.subarray(0, 18)).includes("truncated"));
  const other = new Uint8Array([...TUNE.subarray(0, 14), 0x4d, 0x54, 0x58, 0x58, 0, 0, 0, 1, 0]);
  assert(reason(other).includes("MTrk"));
  const huge = new Uint8Array(MIDI_MAX_BYTES + 1);
  huge.set(TUNE);
  assert(reason(huge).includes("over the limit"));
});

Deno.test("importMidi: a copy with the source hash, or TAE7115 naming the file", async () => {
  const result = await importMidi({ id: "midi.tune", file: "source/tune.mid", bytes: TUNE });
  assertEquals(result.errors, []);
  const hash = await sha256(TUNE);
  assertEquals(result.entry, {
    type: "midi",
    file: "imported/midi.tune.mid",
    hash,
    size: TUNE.length,
    deps: [],
    source: { file: "source/tune.mid", hash },
  });
  assertEquals(result.writes.map((write) => write.file), ["imported/midi.tune.mid"]);
  const bad = await importMidi({ id: "midi.bad", file: "source/bad.mid", bytes: patched(8, 2) });
  assertEquals([bad.entry, bad.writes], [null, []]);
  assert(isToyArtError(bad.errors[0], "TAE7115"));
  assert(bad.errors[0].what.includes("source/bad.mid"), bad.errors[0].what);
  assert(bad.errors[0].what.includes("format 2"), bad.errors[0].what);
});

Deno.test("a Project import: .mid with a sidecar and aliases, .midi with a created sidecar, a quiet rerun", async () => {
  const fixture = await createFixtureProject({
    "source/midi/shop.mid": TUNE,
    "source/midi/shop.mid.asset.json": JSON.stringify({
      type: "assetSidecar",
      formatVersion: 1,
      asset: "midi.shop-tune",
      aliases: ["midi.old-shop"],
    }),
    "source/midi/waltz.midi": TUNE,
  });
  try {
    const first = await importProject(fixture.project, OPTIONS);
    assertEquals(first.errors.map((error) => error.message), []);
    assertEquals(first.warnings, []);
    assertEquals(first.manifest.formatVersion, 5);
    assertEquals(Object.keys(first.manifest.assets), ["midi.shop-tune", "midi.waltz"]);
    const shop = first.manifest.assets["midi.shop-tune"];
    assertEquals([shop.type, shop.file, shop.aliases], [
      "midi",
      "imported/midi.shop-tune.mid",
      ["midi.old-shop"],
    ]);
    assertEquals(first.manifest.assets["midi.waltz"].file, "imported/midi.waltz.midi");
    const root = fixture.contentRoot;
    const copied = await Deno.readFile(new URL("imported/midi.shop-tune.mid", root));
    assertEquals(await sha256(copied), await sha256(TUNE));
    const created = await Deno.readTextFile(new URL("source/midi/waltz.midi.asset.json", root));
    assert(created.includes('"asset": "midi.waltz"'), created);
    const second = await importProject(fixture.project, OPTIONS);
    assertEquals(second.changed, []);
    assertEquals(second.errors, []);
  } finally {
    await removeFixture(fixture);
  }
});

Deno.test("a Project import: a broken .mid is TAE7115; import settings or another type's ID in a midi sidecar fail", async () => {
  const sidecar = (body: Record<string, unknown>) =>
    JSON.stringify({ type: "assetSidecar", formatVersion: 1, ...body });
  const fixture = await createFixtureProject({
    "source/broken.mid": new Uint8Array([0x4d, 0x54, 0x68, 0x64]),
    "source/settings.mid": TUNE,
    "source/settings.mid.asset.json": sidecar({ asset: "midi.settings", import: { audio: {} } }),
    "source/typed.mid": TUNE,
    "source/typed.mid.asset.json": sidecar({ asset: "audio.typed" }),
  });
  try {
    const report = await importProject(fixture.project, OPTIONS);
    const codes = report.errors.map((error) => error.code).sort();
    assertEquals(codes, ["TAE7005", "TAE7115", "TAE7201"]);
    const settings = report.errors.find((error) => error.code === "TAE7201")!;
    assertEquals(settings.problems.map((problem) => problem.path), ["import"]);
    assertEquals(report.manifest.assets, {});
  } finally {
    await removeFixture(fixture);
  }
});
