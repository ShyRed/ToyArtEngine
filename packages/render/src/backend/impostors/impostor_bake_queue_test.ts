/**
 * The Impostor bake queue (M21 contract §9.1, §13): species bake in owner order, each once, only
 * once their owners are drawn; draining it (the Level warm-up) bakes every ready species.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  hasImpostorToBake,
  type ImpostorBakeState,
  nextImpostorToBake,
} from "./impostor_bake_queue.ts";

/** An owner; `meshes` > 0 means its generated content draws it (Owner Batch instances, M23). */
const owner = (species: string, meshes: number) => ({ species, drawn: meshes > 0 });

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

Deno.test("a species waiting for its Generation Cache answer is skipped until it answers", () => {
  const owners = [owner("oak#1", 1), owner("rock#2", 1)];
  const species = new Map<string, ImpostorBakeState>();
  const create = (key: string): ImpostorBakeState => ({ key, baked: false, lookup: "none" });
  assertEquals(nextImpostorToBake(owners, species, create)?.species.key, "oak#1");
  species.set("oak#1", { key: "oak#1", baked: false, lookup: "pending" });
  assertEquals(nextImpostorToBake(owners, species, create)?.species.key, "rock#2");
  species.set("oak#1", { key: "oak#1", baked: false, lookup: "missed" });
  assertEquals(nextImpostorToBake(owners, species, create)?.species.key, "oak#1", "a miss bakes");
});

Deno.test("hasImpostorToBake agrees with the queue and adds no species (M24 impostor-bakes)", () => {
  const owners = [owner("oak#1", 1), owner("fern#3", 0)];
  const species = new Map<string, ImpostorBakeState>();
  assertEquals(hasImpostorToBake(owners, species), true, "a drawn species not seen yet");
  assertEquals(species.size, 0);
  species.set("oak#1", { key: "oak#1", baked: false, lookup: "pending" });
  assertEquals(hasImpostorToBake(owners, species), false, "its lookup counts elsewhere");
  species.set("oak#1", { key: "oak#1", baked: false, lookup: "missed" });
  assertEquals(hasImpostorToBake(owners, species), true);
  species.set("oak#1", { key: "oak#1", baked: true, lookup: "none" });
  assertEquals(hasImpostorToBake(owners, species), false, "fern#3 has no drawn meshes");
});
