/**
 * Serialization flags never change the State Hash (M04 §4.2, D6): `runtime`, `format`, `assetType`
 * and `dependency` are ignored by `hashWorld`, so the same values hash the same with and without
 * them (and code Levels keep their M03 hashes).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createSimulation } from "../loop/simulation.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineComponent } from "./component.ts";
import { hashWorld } from "./hash_world.ts";
import { field } from "./schema.ts";

function hashWith(flagged: boolean): number {
  const Probe = defineComponent("flagHashProbe", {
    doc: "Test-only: the same fields with and without serialization flags.",
    fields: flagged
      ? {
        speed: field.number({ default: 1, runtime: true, doc: "State: speed." }),
        mesh: field.assetId("mesh", { dependency: false }),
        uid: field.stableId(),
        endsAt: field.tick(),
      }
      : {
        speed: field.number({ default: 1 }),
        mesh: field.string({ default: "", maxLength: 96 }),
        uid: field.string({ default: "", maxLength: 512 }),
        endsAt: field.tick({ runtime: false }),
      },
  });
  const simulation = createSimulation({
    seed: 3,
    plugins: [definePlugin({ name: "flagHash", doc: "Probe.", components: [Probe] })],
  });
  simulation.world.spawn({
    flagHashProbe: { speed: 2.5, mesh: "mesh.toy-car", uid: "crate-1", endsAt: 40 },
  } as never);
  simulation.world.spawn({ transform: { position: { x: 1, y: 2, z: 3 } } });
  simulation.step(3);
  const hash = hashWorld(simulation.world);
  simulation.dispose();
  return hash;
}

Deno.test("runtime, format, assetType and dependency flags do not change hashWorld", () => {
  assertEquals(hashWith(true), hashWith(false));
});
