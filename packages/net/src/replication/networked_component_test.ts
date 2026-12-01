/**
 * M10 contract §5.1, §12.3: the `networked` Component (defaults, document form), the `editPlaced`
 * marker, `netRemote` version 2 with `restoreKind`, and `ownershipOf`.
 */

import { assertEquals } from "@std/assert";
import { createSimulation, definePlugin } from "@toyart/core";
import { NetEntity, NetRemote } from "./net_components.ts";
import { EditPlaced, netSchemaPlugin, Networked } from "./networked_component.ts";
import { ownershipOf } from "./ownership_of.ts";

function world() {
  return createSimulation({
    plugins: [
      netSchemaPlugin,
      definePlugin({ name: "netTest", components: [NetEntity, NetRemote] }),
    ],
  }).world;
}

Deno.test("networked is authored and persisted, with the contract's defaults", () => {
  assertEquals([Networked.name, Networked.authored, Networked.persist], ["networked", true, true]);
  assertEquals(Networked.version, 1);
  const w = world();
  const entity = w.spawn({ networked: {} });
  assertEquals(entity.networked, {
    simulation: "delegated",
    transferable: false,
    persist: false,
  });
  assertEquals([EditPlaced.authored, EditPlaced.persist], [false, false]);
  assertEquals(netSchemaPlugin.components.map((c) => c.name), ["networked", "editPlaced"]);
});

Deno.test("netRemote is version 2 with restoreKind defaulting to an empty string", () => {
  assertEquals(NetRemote.version, 2);
  assertEquals(NetRemote.migrations.map((m) => m.from), [1]);
  const w = world();
  const entity = w.spawn({ netRemote: {} });
  assertEquals(entity.netRemote, { restoreKind: "" });
});

Deno.test("ownershipOf: none without netEntity, remote with netRemote, else local", () => {
  const w = world();
  assertEquals(ownershipOf(w, w.spawn({}).id), "none");
  assertEquals(ownershipOf(w, w.spawn({ netEntity: { netId: 2 } }).id), "local");
  assertEquals(ownershipOf(w, w.spawn({ netEntity: { netId: 3 }, netRemote: {} }).id), "remote");
});
