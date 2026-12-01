import { assertEquals } from "@std/assert";
import type { OwnedEntityState } from "../generated/protocol.g.ts";
import { mergeOwnedUpdates } from "./owned_update_merge.ts";

function state(netId: number, fields: Partial<OwnedEntityState> = {}): OwnedEntityState {
  return {
    netId,
    transform: { chunkX: 0, chunkZ: 0, x: 0, y: 0, z: 0, rotation: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    teleport: false,
    level: null,
    prefab: null,
    components: [],
    removedComponents: [],
    ...fields,
  };
}

Deno.test("an entity only in the older update is carried over; a newer Level wins", () => {
  const older = { clientSeq: 1, playerId: 2, entities: [state(5, { level: "level.a" }), state(6)] };
  const newer = { clientSeq: 2, playerId: 2, entities: [state(5, { level: "level.b" }), state(9)] };
  const merged = mergeOwnedUpdates(older, newer);
  assertEquals(merged.clientSeq, 2);
  assertEquals(merged.entities.map((entity) => entity.netId), [5, 6, 9]);
  assertEquals(merged.entities[0].level, "level.b");
  assertEquals(older.entities[0].level, "level.a", "inputs are not modified");
});

Deno.test("a null Level or Prefab in the newer update keeps the older value", () => {
  const merged = mergeOwnedUpdates(
    { clientSeq: 1, playerId: 2, entities: [state(5, { level: "level.a", prefab: "p" })] },
    { clientSeq: 2, playerId: 2, entities: [state(5)] },
  );
  assertEquals([merged.entities[0].level, merged.entities[0].prefab], ["level.a", "p"]);
});
