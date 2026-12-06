/**
 * `validateMusicScore` (TAE7962, M15 contract §3.2): checks a Music Score's layers, sections,
 * stems and notes and throws one error naming the first bad path with every problem attached.
 * Instrument names are checked when the score plays (TAE9810), not here.
 *
 * @module
 */

import { checkKeys, checkNumber, isRecord, join, ProblemList } from "../sfx/sfx_checks.ts";
import { MUSIC_MAX_NOTES_PER_SECTION } from "./music_constants.ts";
import {
  CAMEL_CASE,
  checkList,
  checkName,
  checkRecord,
  checkUnique,
  firstProblem,
  keyPath,
  SECTION_NAME,
} from "./music_checks.ts";
import { musicErrors } from "./music_errors.ts";
import type { MusicScore } from "./music_types.ts";

/** An `audio.*` Asset ID (the Asset ID grammar of `@toyart/assets`). */
const AUDIO_ASSET_ID = /^audio\.[a-z0-9]+(-[a-z0-9]+)*$/;

/** Fields a MusicSong adds to a score; allowed so songs validate as scores. */
const SONG_KEYS = ["style", "seed", "key", "scale", "chords", "motif"];
const SCORE_KEYS = [
  "name",
  "bpm",
  "beatsPerBar",
  "tempoChanges",
  "layers",
  "sections",
  "start",
  ...SONG_KEYS,
];
const SECTION_KEYS = ["name", "bars", "next", "stems", "notes"];
const NOTE_KEYS = ["beat", "length", "note", "velocity", "instrument", "nudgeMs"];
const BPM = { min: 20, max: 300 };
/** Upper bound of beats and lengths in messages (256 bars of 12 beats is far below it). */
const MAX_BEATS = 1e6;

/**
 * Checks `value` as a Music Score and returns it typed. Throws TAE7962 naming the first bad path
 * ("sections[1].notes.melody[3].beat") with every problem attached: tempo 20..300, 1..12 beats
 * per bar, 1..8 uniquely named layers and 1..32 uniquely named sections, every `stems`/`notes` key
 * a layer and every `next`/`start` a section, stems or notes per layer and section (not both),
 * notes sorted inside their section with valid length, note, velocity and nudge, at most
 * `MUSIC_MAX_NOTES_PER_SECTION` notes per section, `audio.*` stems, and no stems in a score with
 * tempo changes.
 */
export function validateMusicScore(value: unknown): MusicScore {
  const problems = new ProblemList();
  const record = checkRecord(value, "", "{ name, bpm, beatsPerBar, layers, sections }", problems);
  if (record !== undefined) checkScoreFields(record, problems);
  const first = firstProblem(problems.problems);
  if (first !== undefined) {
    const score = typeof record?.name === "string" ? record.name : "?";
    throw musicErrors.invalidMusicScore({ score, ...first }, problems.problems);
  }
  return value as MusicScore;
}

function checkScoreFields(score: Record<string, unknown>, problems: ProblemList): void {
  checkKeys(score, SCORE_KEYS, "", problems);
  if (typeof score.name !== "string" || score.name === "") {
    problems.add("name", "must be a non-empty score name");
  }
  checkNumber(score.bpm, "bpm", BPM, problems);
  const barOk = checkNumber(score.beatsPerBar, "beatsPerBar", {
    min: 1,
    max: 12,
    integer: true,
  }, problems);
  const beatsPerBar = barOk ? score.beatsPerBar as number : undefined;
  const hasTempoChanges = checkTempoChanges(score.tempoChanges, problems);

  const layers = checkList(score.layers, "layers", { min: 1, max: 8 }, (layer, path) => {
    const entry = checkRecord(layer, path, "{ name, threshold }", problems);
    if (entry === undefined) return;
    checkKeys(entry, ["name", "threshold", "gainDb"], path, problems);
    checkName(entry.name, join(path, "name"), CAMEL_CASE, "a camelCase layer name", problems);
    if (entry.threshold !== null) {
      checkNumber(entry.threshold, join(path, "threshold"), { min: 0, max: 1 }, problems);
    }
    checkNumber(
      entry.gainDb,
      join(path, "gainDb"),
      { min: -60, max: 12, optional: true },
      problems,
    );
  }, problems);
  const layerNames = (layers ?? []).map((layer) => isRecord(layer) ? layer.name : undefined);
  checkUnique(layerNames, (i) => `layers[${i}].name`, problems);

  const sections = checkList(score.sections, "sections", { min: 1, max: 32 }, () => {}, problems);
  const sectionNames = (sections ?? []).map((section) =>
    isRecord(section) ? section.name : undefined
  );
  checkUnique(sectionNames, (i) => `sections[${i}].name`, problems);
  const context: SectionContext = {
    layers: new Set(layerNames.filter((name) => typeof name === "string")),
    sections: new Set(sectionNames.filter((name) => typeof name === "string")),
    beatsPerBar,
    hasTempoChanges,
  };
  sections?.forEach((section, i) => checkSection(section, `sections[${i}]`, context, problems));
  if (score.start !== undefined && !context.sections.has(score.start)) {
    problems.add("start", `must name a section, got ${JSON.stringify(score.start)}`);
  }
}

/** Checks the tempo changes; returns whether the score has any. */
function checkTempoChanges(value: unknown, problems: ProblemList): boolean {
  if (value === undefined) return false;
  const changes = checkList(value, "tempoChanges", { min: 0, max: 4096 }, (change, path) => {
    const entry = checkRecord(change, path, "{ beat, bpm }", problems);
    if (entry === undefined) return;
    checkKeys(entry, ["beat", "bpm"], path, problems);
    checkNumber(entry.beat, join(path, "beat"), { min: 0, max: MAX_BEATS }, problems);
    checkNumber(entry.bpm, join(path, "bpm"), BPM, problems);
  }, problems);
  changes?.forEach((change, i) => {
    const previous = changes[i - 1];
    if (
      i > 0 && isRecord(change) && isRecord(previous) && typeof change.beat === "number" &&
      typeof previous.beat === "number" && change.beat < previous.beat
    ) {
      problems.add(`tempoChanges[${i}].beat`, "tempo changes are sorted by beat");
    }
  });
  return (changes?.length ?? 0) > 0;
}

interface SectionContext {
  readonly layers: ReadonlySet<unknown>;
  readonly sections: ReadonlySet<unknown>;
  readonly beatsPerBar: number | undefined;
  readonly hasTempoChanges: boolean;
}

function checkSection(
  value: unknown,
  path: string,
  context: SectionContext,
  problems: ProblemList,
): void {
  const section = checkRecord(value, path, "{ name, bars }", problems);
  if (section === undefined) return;
  checkKeys(section, SECTION_KEYS, path, problems);
  checkName(section.name, join(path, "name"), SECTION_NAME, "a section name", problems);
  const barsOk = checkNumber(section.bars, join(path, "bars"), {
    min: 1,
    max: 256,
    integer: true,
  }, problems);
  if (
    section.next !== undefined && section.next !== null && !context.sections.has(section.next)
  ) {
    problems.add(join(path, "next"), `must name a section, got ${JSON.stringify(section.next)}`);
  }
  const stems = section.stems === undefined
    ? undefined
    : checkRecord(section.stems, join(path, "stems"), "{ <layer>: audio.* }", problems);
  for (const [layer, stem] of Object.entries(stems ?? {})) {
    const stemPath = keyPath(join(path, "stems"), layer);
    if (!context.layers.has(layer)) {
      problems.add(stemPath, `"${layer}" is not a layer of the score`);
    }
    if (typeof stem !== "string" || !AUDIO_ASSET_ID.test(stem)) {
      problems.add(stemPath, `must be an audio.* Asset ID, got ${JSON.stringify(stem)}`);
    }
    if (context.hasTempoChanges) {
      problems.add(stemPath, "a score with tempo changes has no stems (stems need one tempo)");
    }
  }
  const notes = section.notes === undefined
    ? undefined
    : checkRecord(section.notes, join(path, "notes"), "{ <layer>: [notes] }", problems);
  const length = barsOk && context.beatsPerBar !== undefined
    ? (section.bars as number) * context.beatsPerBar
    : undefined;
  let count = 0;
  for (const [layer, list] of Object.entries(notes ?? {})) {
    const listPath = keyPath(join(path, "notes"), layer);
    if (!context.layers.has(layer)) {
      problems.add(listPath, `"${layer}" is not a layer of the score`);
    }
    if (stems !== undefined && Object.hasOwn(stems, layer)) {
      problems.add(
        listPath,
        `layer "${layer}" has a stem in this section; stems or notes, not both`,
      );
    }
    if (!Array.isArray(list)) {
      problems.add(listPath, "must be a list of notes");
      continue;
    }
    count += list.length;
    checkNotes(list, listPath, length, problems);
  }
  if (count > MUSIC_MAX_NOTES_PER_SECTION) {
    problems.add(
      join(path, "notes"),
      `holds ${count} notes; a section holds at most ${MUSIC_MAX_NOTES_PER_SECTION}`,
    );
  }
}

function checkNotes(
  notes: readonly unknown[],
  path: string,
  sectionBeats: number | undefined,
  problems: ProblemList,
): void {
  let previousBeat = -Infinity;
  notes.forEach((value, i) => {
    const notePath = `${path}[${i}]`;
    const note = checkRecord(
      value,
      notePath,
      "{ beat, length, note, velocity, instrument }",
      problems,
    );
    if (note === undefined) return;
    checkKeys(note, NOTE_KEYS, notePath, problems);
    const beatOk = checkNumber(note.beat, join(notePath, "beat"), {
      min: 0,
      max: MAX_BEATS,
    }, problems);
    if (beatOk) {
      const beat = note.beat as number;
      if (sectionBeats !== undefined && beat >= sectionBeats) {
        problems.add(join(notePath, "beat"), `must be below the section's ${sectionBeats} beats`);
      }
      if (beat < previousBeat) problems.add(join(notePath, "beat"), "notes are sorted by beat");
      previousBeat = beat;
    }
    checkNumber(note.length, join(notePath, "length"), {
      min: 0,
      max: MAX_BEATS,
      exclusiveMin: true,
    }, problems);
    checkNumber(note.note, join(notePath, "note"), { min: 0, max: 127, integer: true }, problems);
    checkNumber(note.velocity, join(notePath, "velocity"), { min: 0, max: 1 }, problems);
    if (typeof note.instrument !== "string" || note.instrument === "") {
      problems.add(join(notePath, "instrument"), "must be a Toy Instrument name");
    }
    checkNumber(note.nudgeMs, join(notePath, "nudgeMs"), {
      min: -50,
      max: 50,
      optional: true,
    }, problems);
  });
}
