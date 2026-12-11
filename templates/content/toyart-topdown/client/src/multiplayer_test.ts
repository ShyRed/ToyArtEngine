/**
 * Two Players in one garden Room with the Game test kit (`@toyart/engine/testing`):
 * `createTestRoom` starts two headless clients of the Project Definition on one fake realtime
 * server. Each client sees the other Player as a Remote Copy, a clone of its own Player Character;
 * the copy must not carry `styleAnchor`, or the desert Style Zone would see two anchors (TAE4008)
 * and could follow the other Player.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/engine";
import { createTestRoom } from "@toyart/engine/testing";
import { gameProject } from "../toyart.project.ts";

Deno.test("two Players: each client has one Style Anchor, its own Player Character", async () => {
  const logs = captureLogs();
  try {
    const room = await createTestRoom({ clients: 2, world: { project: gameProject } });
    try {
      await room.step(10);
      for (const client of room.clients) {
        const copies = client.world.query({ with: ["netRemote"] }).entities;
        assert(copies.length > 0, "the other Player's Remote Copy");
        const anchors = client.world.query({ with: ["styleAnchor"] }).entities;
        assertEquals(anchors.length, 1, "one Style Anchor");
        assert(anchors[0].playerInput !== undefined, "the anchor is the own Player Character");
      }
    } finally {
      await room.dispose();
    }
  } finally {
    logs.dispose();
  }
  const anchorWarnings = logs.records.filter((entry) => entry.code === "TAE4008");
  assertEquals(anchorWarnings.map((entry) => entry.message), []);
});
