/**
 * Group Camera framing (M20 contract §8.2): a table test over recorded positions of two Players
 * moving apart and back together (`fixtures/group_positions.json`), checked against an independent
 * projection, plus the single-target, anchor-subset, weight and half-extent rules.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { degToRad, type Vec2, type Vec3 } from "@toyart/core";
import fixture from "./fixtures/group_positions.json" with { type: "json" };
import { followPose } from "./follow_pose.ts";
import {
  createGroupFraming,
  frameGroup,
  frameHalfExtents,
  type GroupFramingSettings,
  type GroupFramingTarget,
  type GroupFramingView,
} from "./group_framing.ts";

const VIEW: GroupFramingView = fixture.view;
const SETTINGS: GroupFramingSettings = {
  ...fixture.settings,
  progress: vec(fixture.settings.progress),
};

function vec(values: readonly number[]): Vec3 {
  return { x: values[0], y: values[1], z: values[2] };
}

function targetsOf(positions: readonly (readonly number[])[]): GroupFramingTarget[] {
  return positions.map((position, slot) => ({ position: vec(position), weight: 1, slot }));
}

/**
 * Independent check: does `point` lie inside the frame (margin applied) of a camera placed by
 * `followPose` at `distance` from `centre`? Uses a look-at basis instead of the framing's own.
 */
function insideFrame(
  point: Readonly<Vec3>,
  centre: Readonly<Vec3>,
  distance: number,
  view: GroupFramingView,
  margin: number,
): boolean {
  const pose = { position: { x: 0, y: 0, z: 0 }, target: { x: 0, y: 0, z: 0 } };
  followPose(pose, centre, view.yawDeg, view.pitchDeg, distance);
  const forward = normalize(sub(pose.target, pose.position));
  const right = normalize(cross(forward, { x: 0, y: 1, z: 0 }));
  const up = cross(right, forward);
  const offset = sub(point, pose.position);
  const depth = dot(offset, forward);
  const half = Math.tan(degToRad(view.verticalFovDeg) / 2) * (1 - margin) * depth;
  const slack = 1e-6;
  return depth > 0 && Math.abs(dot(offset, right)) <= half * view.aspect + slack &&
    Math.abs(dot(offset, up)) <= half + slack;
}

Deno.test("frameGroup: two Players spreading and gathering (recorded positions)", () => {
  const out = createGroupFraming();
  let previousDistance = Number.NaN;
  let previousCentre: Vec3 | undefined;
  let previousPhase = "";
  let reachedLimit = false;
  let pulledBack = 0;
  for (const frame of fixture.frames) {
    const targets = targetsOf(frame.positions);
    frameGroup(targets, VIEW, SETTINGS, out);
    const label = `tick ${frame.tick}`;

    // Distance stays in [baseDistance, maxDistance].
    assert(out.distance >= VIEW.baseDistance, label);
    assert(out.distance <= SETTINGS.maxDistance, label);

    if (!out.atLimit) {
      // Rule 1: everyone fits at the distance, and nobody fits any closer once above the base.
      for (const target of targets) {
        assert(
          insideFrame(target.position, out.centre, out.distance, VIEW, SETTINGS.margin),
          label,
        );
      }
      if (out.distance > VIEW.baseDistance + 1e-6) {
        pulledBack++;
        const closer = out.distance - 0.01;
        assert(
          targets.some((t) => !insideFrame(t.position, out.centre, closer, VIEW, SETTINGS.margin)),
          `${label}: a closer camera would still fit both`,
        );
      }
      assertEquals(out.inFrame, [true, true], label);
      assertAlmostEquals(out.centre.x, (targets[0].position.x + targets[1].position.x) / 2, 1e-9);
    } else {
      // Rule 3: stops at maxDistance, frames the lowest slot (no progress), the other is outside.
      reachedLimit = true;
      assertEquals(out.distance, SETTINGS.maxDistance, label);
      assertEquals(out.inFrame, [true, false], label);
      assertEquals(out.centre, targets[0].position, label);
      // At the limit the pair really does not fit around its centre.
      const middle = {
        x: (targets[0].position.x + targets[1].position.x) / 2,
        y: (targets[0].position.y + targets[1].position.y) / 2,
        z: (targets[0].position.z + targets[1].position.z) / 2,
      };
      assert(
        targets.some((t) =>
          !insideFrame(t.position, middle, SETTINGS.maxDistance, VIEW, SETTINGS.margin)
        ),
        label,
      );
    }

    if (frame.phase === previousPhase && !Number.isNaN(previousDistance)) {
      // Monotonic while spreading, then while gathering.
      if (frame.phase === "spreading") assert(out.distance >= previousDistance - 1e-12, label);
      else assert(out.distance <= previousDistance + 1e-12, label);
    }
    if (previousCentre !== undefined && !out.atLimit && frame.tick > 0) {
      // Rule 4: continuous (0.3 m steps move the centre and distance only a little).
      assert(Math.abs(out.distance - previousDistance) < 1.5, `${label}: distance jump`);
      assert(Math.abs(out.centre.x - previousCentre.x) < 0.5, `${label}: centre jump`);
    }
    previousDistance = out.atLimit ? Number.NaN : out.distance;
    previousCentre = out.atLimit ? undefined : { ...out.centre };
    previousPhase = frame.phase;
  }
  assert(reachedLimit, "the recording reaches the zoom-out limit");
  assert(pulledBack >= 10, `pulls back gradually between base and limit (${pulledBack} Ticks)`);
  const last = fixture.frames[fixture.frames.length - 1];
  frameGroup(targetsOf(last.positions), VIEW, SETTINGS, out);
  assertEquals(out.distance, VIEW.baseDistance, "back together: the one-Player distance");
});

Deno.test("frameGroup: a single target gets baseDistance exactly, minDistance when larger", () => {
  const out = createGroupFraming();
  const targets = [{ position: { x: 3, y: 1, z: -7 }, weight: 1, slot: 0 }];
  frameGroup(targets, VIEW, SETTINGS, out);
  assertEquals(out.distance, VIEW.baseDistance);
  assertEquals(out.centre, { x: 3, y: 1, z: -7 });
  assertEquals([out.atLimit, out.inFrame], [false, [true]]);
  frameGroup(targets, VIEW, { ...SETTINGS, minDistance: 25 }, out);
  assertEquals(out.distance, 25);
  // A limit below the one-Player distance never pulls a single Player closer.
  frameGroup(targets, VIEW, { ...SETTINGS, maxDistance: 10 }, out);
  assertEquals([out.distance, out.atLimit], [VIEW.baseDistance, false]);
});

Deno.test("frameGroup: no targets keeps the one-Player distance at the origin", () => {
  const out = createGroupFraming();
  frameGroup([], VIEW, SETTINGS, out);
  assertEquals(out.centre, { x: 0, y: 0, z: 0 });
  assertEquals([out.distance, out.atLimit, out.inFrame], [VIEW.baseDistance, false, []]);
});

Deno.test("frameGroup: the centre is weighted; zero total weight gives the plain mean", () => {
  const out = createGroupFraming();
  frameGroup(
    [
      { position: { x: 0, y: 0, z: 0 }, weight: 1, slot: 0 },
      { position: { x: 3, y: 0, z: 0 }, weight: 2, slot: 4 },
    ],
    VIEW,
    SETTINGS,
    out,
  );
  assertAlmostEquals(out.centre.x, 2, 1e-12);
  frameGroup(
    [
      { position: { x: 0, y: 0, z: 0 }, weight: 0, slot: 4 },
      { position: { x: 3, y: 0, z: 0 }, weight: 0, slot: 5 },
    ],
    VIEW,
    SETTINGS,
    out,
  );
  assertAlmostEquals(out.centre.x, 1.5, 1e-12);
});

const FAR_APART = [
  { position: { x: -30, y: 0, z: 0 }, weight: 1, slot: 0 },
  { position: { x: 30, y: 0, z: 0 }, weight: 1, slot: 1 },
];

Deno.test("frameGroup: at the limit with progress the Player farthest along it is framed", () => {
  const out = createGroupFraming();
  frameGroup(FAR_APART, VIEW, { ...SETTINGS, progress: { x: 1, y: 0, z: 0 } }, out);
  assertEquals([out.atLimit, out.inFrame], [true, [false, true]]);
  assertEquals(out.centre, { x: 30, y: 0, z: 0 });
  frameGroup(FAR_APART, VIEW, { ...SETTINGS, progress: { x: -1, y: 0, z: 0 } }, out);
  assertEquals(out.inFrame, [true, false]);
});

Deno.test("frameGroup: without progress, or when progress ties, the lowest slot is framed", () => {
  const out = createGroupFraming();
  const swapped = [FAR_APART[1], { ...FAR_APART[0], slot: 2 }]; // slot 1 at +x, slot 2 at -x
  frameGroup(swapped, VIEW, SETTINGS, out);
  assertEquals(out.inFrame, [true, false]);
  // Progress along Z cannot tell them apart (both centres at z 0): the slot rule decides.
  frameGroup(swapped, VIEW, { ...SETTINGS, progress: { x: 0, y: 0, z: -1 } }, out);
  assertEquals(out.inFrame, [true, false]);
});

Deno.test("frameGroup: the anchor subset is the largest subset that fits, before any tie rule", () => {
  const out = createGroupFraming();
  const targets = [
    { position: { x: -30, y: 0, z: 0 }, weight: 1, slot: 0 },
    { position: { x: 29, y: 0, z: 0 }, weight: 1, slot: 1 },
    { position: { x: 31, y: 0, z: 0 }, weight: 1, slot: 2 },
  ];
  frameGroup(targets, VIEW, { ...SETTINGS, progress: { x: -1, y: 0, z: 0 } }, out);
  assertEquals([out.atLimit, out.inFrame], [true, [false, true, true]]);
  assertAlmostEquals(out.centre.x, 30, 1e-12);
});

Deno.test("frameGroup: more targets than the exhaustive cap drops the most demanding ones", () => {
  const out = createGroupFraming();
  const targets: GroupFramingTarget[] = [];
  for (let index = 0; index < 11; index++) {
    targets.push({ position: { x: index * 0.1, y: 0, z: 0 }, weight: 1, slot: index });
  }
  targets.push({ position: { x: 80, y: 0, z: 0 }, weight: 1, slot: 11 });
  frameGroup(targets, VIEW, SETTINGS, out);
  assert(out.atLimit);
  assertEquals(out.inFrame.filter((inside) => inside).length, 11);
  assertEquals(out.inFrame[11], false);
  assertAlmostEquals(out.centre.x, 0.5, 1e-12);
});

Deno.test("frameGroup: reuses out and sizes inFrame to the target count", () => {
  const out = createGroupFraming();
  frameGroup(FAR_APART, VIEW, SETTINGS, out);
  const inFrame = out.inFrame;
  const centre = out.centre;
  frameGroup([FAR_APART[0]], VIEW, SETTINGS, out);
  assert(out.inFrame === inFrame && out.centre === centre);
  assertEquals(out.inFrame.length, 1);
});

Deno.test("frameHalfExtents: tan(fov/2) × distance × (1 − margin), width × aspect", () => {
  const out: Vec2 = { x: 0, y: 0 };
  const view = { ...VIEW, verticalFovDeg: 90, aspect: 2 };
  assert(frameHalfExtents(view, 10, 0.2, out) === out);
  assertAlmostEquals(out.y, 8, 1e-12);
  assertAlmostEquals(out.x, 16, 1e-12);
});

function sub(a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot(a: Readonly<Vec3>, b: Readonly<Vec3>): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function normalize(a: Readonly<Vec3>): Vec3 {
  const length = Math.hypot(a.x, a.y, a.z);
  return { x: a.x / length, y: a.y / length, z: a.z / length };
}
