import { assertEquals, assertThrows } from "@std/assert";
import {
  chordNotes,
  chordOf,
  foldIntoRange,
  isChordTone,
  NOTE_NAMES,
  noteHz,
  noteNumber,
  parseChord,
  PITCH_CLASSES,
  scaleNotes,
  SCALES,
} from "./theory.ts";

Deno.test("note numbers follow scientific pitch (C4 = 60, A4 = 69 = 440 Hz)", () => {
  assertEquals(noteNumber("C", 4), 60);
  assertEquals(noteNumber("A", 4), 69);
  assertEquals(noteNumber("Bb", 2), 46);
  assertEquals(noteNumber("C#", -1), 1);
  assertEquals(noteHz(69), 440);
  assertEquals(Math.round(noteHz(60) * 100) / 100, 261.63);
});

Deno.test("enharmonic note names share a pitch class", () => {
  assertEquals(NOTE_NAMES.length, 17);
  assertEquals(PITCH_CLASSES["C#"], PITCH_CLASSES.Db);
  assertEquals(PITCH_CLASSES["A#"], PITCH_CLASSES.Bb);
});

Deno.test("scales are ascending steps from the root", () => {
  for (const steps of Object.values(SCALES)) {
    assertEquals(steps[0], 0);
    for (let i = 1; i < steps.length; i++) assertEquals(steps[i] > steps[i - 1], true);
  }
  assertEquals(scaleNotes("C", "major", 60, 72), [60, 62, 64, 65, 67, 69, 71, 72]);
  assertEquals(scaleNotes("G", "majorPentatonic", 55, 67), [55, 57, 59, 62, 64, 67]);
  assertEquals(scaleNotes("D", "dorian", 62, 74), [62, 64, 65, 67, 69, 71, 72, 74]);
  assertEquals(scaleNotes("F", "mixolydian", 65, 77), [65, 67, 69, 70, 72, 74, 75, 77]);
  assertEquals(scaleNotes("A", "harmonicMinor", 69, 81), [69, 71, 72, 74, 76, 77, 80, 81]);
});

Deno.test("roman numerals name chords by case, accidentals and extensions", () => {
  const symbols = (
    romans: string[],
    key: Parameters<typeof chordOf>[1],
    scale = "major" as const,
  ) => romans.map((roman) => chordOf(roman, key, scale).symbol);
  assertEquals(symbols(["I", "ii", "iii", "IV", "V", "vi", "vii°"], "C"), [
    "C",
    "Dm",
    "Em",
    "F",
    "G",
    "Am",
    "Bdim",
  ]);
  assertEquals(symbols(["I", "bVII", "IV", "V7", "IVmaj7"], "G"), ["G", "F", "C", "D7", "Cmaj7"]);
  assertEquals(symbols(["I", "V", "vi", "IV"], "Bb"), ["Bb", "F", "Gm", "Eb"]);
  assertEquals(symbols(["ii7", "vii°7", "I6", "Isus4", "Iadd9"], "C"), [
    "Dm7",
    "Bdim7",
    "C6",
    "Csus4",
    "Cadd9",
  ]);
  assertEquals(chordOf("V7", "C", "major").pitchClasses, [7, 11, 2, 5]);
  assertEquals(chordOf("IVmaj7", "C", "major").intervals, [0, 4, 7, 11]);
});

Deno.test("numerals count the scale's degrees; accidentals alter the major scale's", () => {
  // Mixolydian's own seventh degree is already flat; bVII names the same chord root.
  assertEquals(chordOf("VII", "C", "mixolydian").root, 10);
  assertEquals(chordOf("bVII", "C", "mixolydian").root, 10);
  assertEquals(chordOf("bVII", "C", "major").root, 10);
  assertEquals(chordOf("III", "A", "naturalMinor").symbol, "C");
  // A pentatonic counts its major scale, so IV exists.
  assertEquals(chordOf("IV", "C", "majorPentatonic").symbol, "F");
  assertEquals(chordOf("#iv°", "C", "major").symbol, "F#dim");
});

Deno.test("unknown numerals are undefined from parseChord and throw from chordOf", () => {
  for (const roman of ["VIII", "X", "Imaj9", "", "vii°maj7", "IV7b9"]) {
    assertEquals(parseChord(roman, "C", "major"), undefined, roman);
  }
  assertThrows(() => chordOf("H", "C", "major"), RangeError);
});

Deno.test("chord tones, chord notes and octave folding", () => {
  const g7 = chordOf("V7", "C", "major");
  assertEquals(isChordTone(g7, 67), true);
  assertEquals(isChordTone(g7, 65), true);
  assertEquals(isChordTone(g7, 64), false);
  assertEquals(chordNotes(chordOf("I", "C", "major"), 60, 72), [60, 64, 67, 72]);
  assertEquals(foldIntoRange(50, 60, 72), 62);
  assertEquals(foldIntoRange(90, 60, 72), 66);
  assertEquals(foldIntoRange(64, 60, 72), 64);
});
