/**
 * Gameplay never relies on colour alone (M18 contract I5, §13.2): `docs/accessibility.md` lists a
 * non-colour cue for every Signal Slot. The test fails when a slot of {@link SIGNAL_SLOTS} has no
 * row in that table, when its cue is empty, or when the table lists a slot that does not exist.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { SIGNAL_SLOTS } from "./signal_slots.ts";

const GUIDE = new URL("../../../../docs/accessibility.md", import.meta.url);

/** The rows of the Signal Slot table: slot name to its cue (`| \`slot\` | meaning | cue |`). */
async function listedCues(): Promise<Map<string, string>> {
  const text = await Deno.readTextFile(GUIDE);
  const cues = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split("|").map((cell) => cell.trim());
    // ["", "`slot`", meaning, cue, ""]
    if (cells.length !== 5) continue;
    const slot = /^`([a-z0-9-]+)`$/.exec(cells[1]);
    if (slot === null) continue;
    cues.set(slot[1], cells[3]);
  }
  return cues;
}

Deno.test("docs/accessibility.md lists a non-colour cue for every Signal Slot", async () => {
  const cues = await listedCues();
  for (const slot of SIGNAL_SLOTS) {
    assert(cues.has(slot), `docs/accessibility.md has no row for Signal Slot "${slot}"`);
    assert(cues.get(slot)!.length > 0, `Signal Slot "${slot}" has an empty cue`);
  }
});

Deno.test("docs/accessibility.md lists only real Signal Slots", async () => {
  const cues = await listedCues();
  const unknown = [...cues.keys()].filter((slot) => !SIGNAL_SLOTS.includes(slot as never));
  assertEquals(unknown, [], "rows for slots that SIGNAL_SLOTS does not name");
});
