/**
 * The per-Frame hooks of the M21 visual members: a regular Frame runs every member's
 * `beforeDraw`; a deterministic capture's view (§16) re-plans only the members that plan by the
 * camera (the environment's probe and light shafts, Grass Fields and Impostors), so the capture
 * draws the plan of its own snapped camera.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  type VisualMembers,
  visualMembersBeforeDraw,
  visualMembersPlanView,
} from "./visual_members.ts";

function recordingMembers(calls: string[]): VisualMembers {
  const member = (name: string) => ({
    beforeDraw: () => calls.push(name),
    planView: () => calls.push(`${name}.planView`),
    applyQuality: () => {},
    dispose: () => {},
  });
  return {
    environment: member("environment"),
    bakes: member("bakes"),
    grass: member("grass"),
    impostors: member("impostors"),
    bakeBudget: { beginFrame: () => calls.push("bakeBudget.beginFrame") },
  } as unknown as VisualMembers;
}

Deno.test("a regular Frame begins the shared bake budget, then runs every member's beforeDraw", () => {
  const calls: string[] = [];
  visualMembersBeforeDraw(recordingMembers(calls));
  assertEquals(calls, ["bakeBudget.beginFrame", "environment", "bakes", "grass", "impostors"]);
});

Deno.test("a capture's view re-plans the environment's view, the grass and the Impostors only", () => {
  const calls: string[] = [];
  visualMembersPlanView(recordingMembers(calls));
  assertEquals(calls, ["environment.planView", "grass", "impostors"]);
});
