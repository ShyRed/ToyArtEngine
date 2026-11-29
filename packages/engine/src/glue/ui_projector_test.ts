/**
 * The UiProjector glue (M05 §7.1) forwards to the Renderer's projection members and projects
 * nothing for a renderer without them.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { Entity, Vec3 } from "@toyart/core";
import type { OverlayPoint } from "@toyart/ui";
import { createUiProjector } from "./ui_projector.ts";

/** A stand-in Entity handle (only its id is read). */
const entity = (id: number) => ({ id }) as unknown as Entity;

Deno.test("createUiProjector forwards projectEntity and projectPoint to the renderer", () => {
  const calls: string[] = [];
  const projector = createUiProjector({
    projectEntity(entity: Entity, offset: Readonly<Vec3>, out: OverlayPoint) {
      calls.push(`entity ${entity.id} ${offset.y}`);
      out.x = 10;
      out.y = 20;
      out.depth = 0.5;
      return true;
    },
    projectPoint(position: Readonly<Vec3>, out: OverlayPoint) {
      calls.push(`point ${position.x}`);
      out.x = 1;
      return position.z < 0;
    },
  });
  const out: OverlayPoint = { x: 0, y: 0, depth: 0 };
  assertEquals(projector.projectEntity(entity(7), { x: 0, y: 1.2, z: 0 }, out), true);
  assertEquals(out, { x: 10, y: 20, depth: 0.5 });
  assertEquals(projector.projectPoint({ x: 3, y: 0, z: 1 }, out), false);
  assertEquals(calls, ["entity 7 1.2", "point 3"]);
});

Deno.test("a renderer without projection members projects nothing", () => {
  const projector = createUiProjector({});
  const out: OverlayPoint = { x: 0, y: 0, depth: 0 };
  assertEquals(projector.projectEntity(entity(1), { x: 0, y: 0, z: 0 }, out), false);
  assertEquals(projector.projectPoint({ x: 0, y: 0, z: 0 }, out), false);
});
