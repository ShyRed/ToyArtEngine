/**
 * The Impostor bake queue (M21 contract §9.1, §13): species bake in owner order, each once, only
 * once their meshes are drawn; draining it (the Level warm-up) bakes every ready species.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { type ImpostorBakeState, nextImpostorToBake } from "./impostor_bake_queue.ts";

const owner = (species: string, meshes: number) => ({
  species,
  meshes: Array.from({ length: meshes }, () => ({})),
});

Deno.test("the warm-up drains the queue: every species with drawn meshes bakes once", () => {
  const owners = [owner("oak#1", 2), owner("oak#1", 2), owner("fern#3", 0), owner("rock#2", 1)];
  const species = new Map<string, ImpostorBakeState>();
  const created: string[] = [];
  const create = (key: string) => {
    created.push(key);
    return { key, baked: false };
  };
  const baked: string[] = [];
  for (let next = nextImpostorToBake(owners, species, create); next !== null;) {
    baked.push(next.species.key);
    next.species.baked = true;
    next = nextImpostorToBake(owners, species, create);
  }
  assertEquals(baked, ["oak#1", "rock#2"]);
  assertEquals(created, ["oak#1", "fern#3", "rock#2"], "each species is created once");
  assertEquals(species.get("fern#3")?.baked, false, "no meshes drawn yet: it waits for play");

  owners[2] = owner("fern#3", 1);
  assertEquals(nextImpostorToBake(owners, species, create)?.species.key, "fern#3");
});
