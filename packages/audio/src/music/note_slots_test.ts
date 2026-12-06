/**
 * Note slots (M15 contract §6.4): the velocity curve, slot reuse, stealing the earliest note,
 * sustain releases and cancelling notes that have not started.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { STEAL_FADE_S } from "../audio_constants.ts";
import {
  createFakeAudioContext,
  type FakeAudioBufferSourceNode,
  type FakeAudioContext,
  type FakeGainNode,
} from "../../testing.ts";
import { NoteSlots, type NoteStart, velocityGain } from "./note_slots.ts";

/** A note record into `destination` with a 1 s buffer. */
function note(context: FakeAudioContext, destination: AudioNode, startS: number): NoteStart {
  return {
    buffer: context.createBuffer(1, 48_000, 48_000) as unknown as AudioBuffer,
    playbackRate: 1,
    startS,
    gain: 1,
    holdEndS: NaN,
    releaseS: 0,
    destination,
    group: 1,
  };
}

const sources = (context: FakeAudioContext) =>
  context.nodesOf<FakeAudioBufferSourceNode>("bufferSource");

Deno.test("velocity maps to gain over a 24 dB range", () => {
  assertEquals(velocityGain(1), 1);
  assertAlmostEquals(velocityGain(0), 10 ** (-24 / 20), 1e-12);
  assertAlmostEquals(velocityGain(0.5), 10 ** (-12 / 20), 1e-12);
  assertEquals(velocityGain(2), 1, "clamped");
});

Deno.test("a note plays its buffer from a slot gain into its layer", () => {
  const context = createFakeAudioContext();
  const layer = context.createGain() as unknown as AudioNode;
  const slots = new NoteSlots(context.asContext(), 4);
  slots.start({ ...note(context, layer, 0.5), playbackRate: 1.5, gain: 0.25 });
  const [source] = sources(context);
  assertEquals(source.startedAt, 0.5);
  assertEquals(source.playbackRate.value, 1.5);
  const slotGain = [...source.outputs][0] as FakeGainNode;
  assertEquals(slotGain.gain.valueAt(0.6), 0.25);
  assertEquals(slotGain.reaches(layer as never), true);
  assertEquals(slots.sounding(0.6), 1);
  assertEquals(slots.sounding(0.4), 0);
});

Deno.test("a full pool steals the note that started earliest with the steal fade", () => {
  const context = createFakeAudioContext();
  const layer = context.createGain() as unknown as AudioNode;
  const slots = new NoteSlots(context.asContext(), 2);
  slots.start(note(context, layer, 0.2));
  slots.start(note(context, layer, 0.1));
  slots.start(note(context, layer, 0.3));
  const [first, second, third] = sources(context);
  assertEquals(slots.stolen, 1);
  assertEquals(second.stoppedAt, 0.3, "the earliest note stops where the new one starts");
  assertEquals(first.stoppedAt, null);
  const gain = ([...third.outputs][0] as FakeGainNode).gain;
  assertAlmostEquals(gain.valueAt(0.3 - STEAL_FADE_S / 2), 0.5, 1e-9);
  assertEquals(gain.valueAt(0.31), 1, "the new note's own level");
});

Deno.test("a sustain note releases at its hold end; ring-out notes end with their buffer", () => {
  const context = createFakeAudioContext();
  const layer = context.createGain() as unknown as AudioNode;
  const slots = new NoteSlots(context.asContext(), 4);
  slots.start({ ...note(context, layer, 0), holdEndS: 0.4, releaseS: 0.1 });
  const [held] = sources(context);
  assertAlmostEquals(held.stoppedAt!, 0.5, 1e-12);
  const gain = ([...held.outputs][0] as FakeGainNode).gain;
  assertAlmostEquals(gain.valueAt(0.45), 0.5, 1e-9);
  context.setTime(0.6);
  assertEquals(slots.sounding(0.6), 0);
});

Deno.test("cancelFrom stops notes of a group that have not started", () => {
  const context = createFakeAudioContext();
  const layer = context.createGain() as unknown as AudioNode;
  const slots = new NoteSlots(context.asContext(), 4);
  slots.start(note(context, layer, 0));
  slots.start(note(context, layer, 1));
  slots.start({ ...note(context, layer, 1.5), group: 2 });
  context.setTime(0.1);
  assertEquals(slots.cancelFrom(1, 0), 1, "only the unstarted note of group 1");
  const [started, later, other] = sources(context);
  assertEquals(started.stoppedAt, null);
  assertEquals(later.stoppedAt, 0);
  assertEquals(other.stoppedAt, null);
});
