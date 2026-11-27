/**
 * Compile-time checks of the World's typed string API (invariant 2, CORE-01). Every
 * `@ts-expect-error` line must fail to compile; `deno check`/`deno test` fail if one stops failing.
 */

import { assert } from "@std/assert";
import type { ComponentTypes } from "../../mod.ts";
import type { Entity, EntityId, EntityWith } from "./entity.ts";
import type { World } from "./world.ts";
import "./test_world.ts";

/** Never called: the body only has to type-check. */
function typeCases(world: World, entity: Entity): void {
  const spawned = world.spawn({ transform: { position: { y: -0.3 } }, hidden: {} });
  const narrowed: EntityWith<"transform" | "hidden"> = spawned;
  narrowed.transform.position.x += 1; // fields stay mutable

  // @ts-expect-error invariant 2: Component keys are readonly on Entities.
  spawned.transform = structuredClone(spawned.transform);
  // @ts-expect-error the id is readonly too.
  spawned.id = 3 as EntityId;

  // @ts-expect-error a typo in a Component name is rejected at compile time.
  world.spawn({ transfrom: {} });
  // @ts-expect-error a wrong field type is rejected.
  world.spawn({ transform: { position: { x: "1" } } });
  // @ts-expect-error `id` is not spawn data.
  world.spawn({ id: 4 });

  // @ts-expect-error without a has() check the Component may be missing.
  const maybe: ComponentTypes["transform"] = entity.transform;
  if (world.has(entity, "transform")) {
    const sure: ComponentTypes["transform"] = entity.transform;
    sure.scale.y = 2;
  }

  // @ts-expect-error a raw number is not an EntityId.
  world.get(5);
  world.get(5 as EntityId);
  const parentRef: EntityId | null = spawned.id;
  world.spawn({ parent: { entity: parentRef } });
  // @ts-expect-error parent.entity takes an EntityId, not a number.
  world.spawn({ parent: { entity: 5 } });

  // @ts-expect-error unknown Component names in queries.
  world.query({ with: ["movr"] });
  for (const member of world.query({ with: ["transform", "ecsTestMover"] })) {
    member.ecsTestMover.speed += member.transform.position.x;
  }

  const mover: ComponentTypes["ecsTestMover"] = world.ensure(entity, "ecsTestMover", { speed: 1 });
  // @ts-expect-error ensure's init is checked against the schema type.
  world.ensure(entity, "ecsTestMover", { speed: "fast" });
  world.add(entity, "ecsTestMover", { direction: { y: 1 } });
  // @ts-expect-error add's data is checked against the schema type.
  world.add(entity, "ecsTestMover", { mode: "fly" });

  // @ts-expect-error unknown Resource names are rejected.
  world.resource("nope");
  const origin = world.resource("floatingOrigin");
  // @ts-expect-error Resource fields declared readonly stay readonly.
  origin.version = 2;

  void [maybe, mover];
}

Deno.test("World type cases compile (see the @ts-expect-error lines)", () => {
  assert(typeof typeCases === "function");
});
