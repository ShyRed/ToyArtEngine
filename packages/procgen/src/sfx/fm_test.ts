import { assert, assertAlmostEquals } from "@std/assert";
import { FmVoice } from "./fm.ts";

const RATE = 48000;

Deno.test("with no envelope on the index the FM voice is a plain sine", () => {
  const voice = new FmVoice(3.5, 2, RATE);
  for (let i = 0; i < 100; i++) {
    assertAlmostEquals(voice.next(1000, 0), Math.sin(2 * Math.PI * 1000 * i / RATE), 1e-9);
  }
});

Deno.test("the envelope scales the modulation index", () => {
  const full = new FmVoice(3.5, 2, RATE);
  const plain = new FmVoice(3.5, 2, RATE);
  let differs = false;
  for (let i = 0; i < 100; i++) if (full.next(1000, 1) !== plain.next(1000, 0)) differs = true;
  assert(differs);
});
