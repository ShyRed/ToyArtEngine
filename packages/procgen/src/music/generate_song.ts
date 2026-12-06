/**
 * `generateSong` (PROC-14, M15 contract §7.2–§7.3): turns a Music Style and a seed into a
 * playable song. The song seed draws, in order, the tempo, key, scale, one progression per
 * section name and the Motif; every part after that (lead, base, rhythm, sparkle, tension,
 * world, humanizing, variations) draws from its own derived seed, so a part never moves another.
 * Pure and deterministic: no DOM, no `Math.random`, no clock.
 *
 * @module
 */

import { SeededRandom } from "../../../core/src/random/seeded_random.ts";
import { checkEnum, checkNumber, ProblemList } from "../sfx/sfx_checks.ts";
import { generateBase } from "./base_layer.ts";
import { distinctSections, placeLead, planSections } from "./harmony.ts";
import { humanizeLayer } from "./humanize.ts";
import { IntervalShares } from "./interval_shares.ts";
import { generateLead } from "./melody.ts";
import { generateMotif } from "./motif.ts";
import { firstProblem } from "./music_checks.ts";
import { DEFAULT_LAYER_THRESHOLDS, STANDARD_LAYERS } from "./music_constants.ts";
import { musicErrors } from "./music_errors.ts";
import type {
  MusicLayerName,
  MusicLayerSpec,
  MusicNote,
  MusicSectionSpec,
  MusicSong,
  MusicStyle,
  SongOverrides,
} from "./music_types.ts";
import { generateRhythm } from "./rhythm_layer.ts";
import type { LeadPart, RawNote, SectionPlan, SongPlan } from "./song_parts.ts";
import { validateMusicStyle } from "./style_check.ts";
import { chordOf, NOTE_NAMES, SCALE_NAMES } from "./theory.ts";
import { generateSparkle, generateTension, generateWorld } from "./upper_layers.ts";

/**
 * Generates a song from `style` and `seed` (a uint32; other numbers are normalized with `>>> 0`).
 * The same `(style, seed, overrides)` gives a deep-equal song. Overrides replace the drawn tempo,
 * key or scale but keep the draw order, so the progressions and the Motif stay as without them
 * (the Motif's degrees also keep under a key override). Validates the style and the overrides
 * (TAE7960).
 */
export function generateSong(
  style: MusicStyle,
  seed: number,
  overrides: SongOverrides = {},
): MusicSong {
  validateMusicStyle(style);
  validateOverrides(style, overrides);
  const songSeed = seed >>> 0;
  const random = new SeededRandom(songSeed);
  const bpm = pick(random.int(style.bpm[0], style.bpm[1]), overrides.bpm);
  const key = pick(random.pick(style.keys), overrides.key);
  const scale = pick(random.pick(style.scales), overrides.scale);
  const names = distinctSections(style.form);
  const progressionOf = new Map(
    names.map((name) => [name, random.int(0, style.progressions.length - 1)] as const),
  );
  const sections = planSections(style, key, scale, progressionOf);
  const first = sections[0];
  const motifChords = first.romans.slice(0, 2).map((roman) => chordOf(roman, "C", scale));
  const { motif, bars: motifBars } = generateMotif(random, style, scale, motifChords);
  const { tonic, window } = placeLead(style, key, scale, motif);
  const plan: SongPlan = {
    style,
    seed: songSeed,
    key,
    scale,
    beatsPerBar: style.beatsPerBar,
    sectionBars: style.sectionBars,
    motif,
    motifBars,
    tonic,
    window,
    sections,
  };

  const layers = songLayers(style);
  const shares = new IntervalShares(style.melody);
  const sectionSpecs = sections.map((section, i) =>
    composeSection(plan, section, i === 0, layers, shares)
  );
  return {
    name: `style:${style.name}#${songSeed}`,
    bpm,
    beatsPerBar: style.beatsPerBar,
    layers,
    sections: sectionSpecs,
    start: first.name,
    style: style.name,
    seed: songSeed,
    key,
    scale,
    chords: Object.fromEntries(
      sections.map((section) => [section.name, section.chords.map((chord) => chord.symbol)]),
    ),
    motif,
  };
}

function pick<T>(drawn: T, override: T | undefined): T {
  return override === undefined ? drawn : override;
}

/** The style's layers in standard order, with its thresholds and gains. */
function songLayers(style: MusicStyle): MusicLayerSpec[] {
  return STANDARD_LAYERS.filter((name) => style.layers[name] !== undefined).map((name) => {
    const layer = style.layers[name]!;
    const spec: MusicLayerSpec = {
      name,
      threshold: layer.threshold === undefined ? DEFAULT_LAYER_THRESHOLDS[name] : layer.threshold,
    };
    return layer.gainDb === undefined ? spec : { ...spec, gainDb: layer.gainDb };
  });
}

/** One Music Section: every layer's notes, swung and humanized. */
function composeSection(
  plan: SongPlan,
  section: SectionPlan,
  statesMotif: boolean,
  layers: readonly MusicLayerSpec[],
  shares: IntervalShares,
): MusicSectionSpec {
  const style = plan.style;
  const instruments = (name: MusicLayerName) => style.layers[name]?.instruments ?? [];
  const leadInstrument = instruments("melody")[0] ?? instruments("world")[0] ?? "marimba";
  const lead: LeadPart = generateLead(plan, section, statesMotif, leadInstrument, shares);
  const raw: Record<MusicLayerName, () => RawNote[]> = {
    base: () => generateBase(plan, section, instruments("base")),
    rhythm: () => generateRhythm(plan, section, instruments("rhythm")),
    melody: () => [...lead.notes],
    sparkle: () => generateSparkle(plan, section, lead, instruments("sparkle")[0]),
    tension: () => generateTension(plan, section, instruments("tension")[0]),
    world: () => generateWorld(lead, instruments("world")[0]),
  };
  const notes: Record<string, readonly MusicNote[]> = {};
  for (const layer of layers) {
    const name = layer.name as MusicLayerName;
    notes[name] = humanizeLayer(raw[name](), style, plan.seed, section.name, name);
  }
  return { name: section.name, bars: plan.sectionBars, next: section.next, notes };
}

function validateOverrides(style: MusicStyle, overrides: SongOverrides): void {
  const problems = new ProblemList();
  checkNumber(overrides.bpm, "overrides.bpm", { min: 20, max: 300, optional: true }, problems);
  checkEnum(overrides.key, "overrides.key", NOTE_NAMES, true, problems);
  checkEnum(overrides.scale, "overrides.scale", SCALE_NAMES, true, problems);
  const first = firstProblem(problems.problems);
  if (first !== undefined) {
    throw musicErrors.invalidMusicStyle({ style: style.name, ...first }, problems.problems);
  }
}
