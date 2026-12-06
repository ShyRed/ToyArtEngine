/**
 * `hashSongNotes` (M15 contract §7.2): a short fingerprint of a score's note events, pinned by
 * tests so a change to the sequencer's output is always deliberate.
 *
 * @module
 */

import type { MusicScore } from "./music_types.ts";

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/**
 * 32-bit FNV-1a over the canonical note list, 8 lowercase hex digits. The list holds one line per
 * note, sections in score order, layers in the score's layer order:
 * `section|layer|beat|length|note|velocity|instrument|nudge\n` (numbers in JavaScript's shortest
 * form, nudge 0 when absent). Each UTF-16 code unit is fed as two bytes, low byte first. Stems,
 * names and tempo are not part of it.
 */
export function hashSongNotes(score: MusicScore): string {
  let hash = FNV_OFFSET;
  const feed = (text: string) => {
    for (let i = 0; i < text.length; i++) {
      const unit = text.charCodeAt(i);
      hash = Math.imul(hash ^ (unit & 0xff), FNV_PRIME);
      hash = Math.imul(hash ^ (unit >>> 8), FNV_PRIME);
    }
  };
  for (const section of score.sections) {
    for (const layer of score.layers) {
      const notes = ownEntry(section.notes, layer.name);
      if (notes === undefined) continue;
      for (const note of notes) {
        feed(
          `${section.name}|${layer.name}|${note.beat}|${note.length}|${note.note}|${note.velocity}|${note.instrument}|${
            note.nudgeMs ?? 0
          }\n`,
        );
      }
    }
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** `record[key]` when it is the record's own entry, else undefined. */
function ownEntry<T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;
}
