/**
 * Level "platformerCourse" (M02 contract §11.1): a side-scroller course in the Storybook block kit
 * (1 m units, 0.5 m grid, 3 m deep ground blocks), left to right on the lane z = 0:
 *
 * | x (m)      | Section          | Feature        |
 * | ---------- | ---------------- | -------------- |
 * | -6 .. 27.5 | start, 2 m and 3.5 m gaps | PHY-10 jump |
 * | 30 .. 51.5 | 30° and 45° ramps (walkable), 50° ramp (blocks; its ledge needs a jump) | PHY-09 |
 * | 54 .. 61   | 0.3 m stair, then a 0.45 m step that blocks walking | PHY-09 |
 * | 64 .. 100  | sliding platform, one-way lift in a shaft, circling platform | PHY-13 |
 * | 102.5 .. 105.5 | one-way caps with tops at 1.5, 3.0 and 4.5 m | PHY-14 |
 * | 110 .. 113.5 | wall-jump shaft (two 10 m walls 2.5 m apart) with a camera zone | PHY-10, REN-06 |
 * | 116        | goal flag | |
 * | 117.5 .. 130 | bumper and toy bin with `blocks` sleeping toy blocks | PHY-02, PHY-18 |
 * | 140        | Level portal to `level.net-yard` | WLD-14, M10 |
 *
 * Gears (sensor pickups) sit along the way. {@link COURSE} names the coordinates the scripted
 * recordings and the tests use.
 *
 * @module
 */

import { defineLevel, type LevelDefinition, type SpawnData } from "@toyart/engine";
import {
  circlePoints,
  gear,
  goalFlag,
  movingPlatform,
  oneWay,
  ramp,
  span,
  TOY_BLOCK_SIZE,
  toyBlock,
  triggerZone,
} from "./block_kit.ts";

/** Key coordinates of the course (World Positions, meters). */
export const COURSE = {
  /** Right edge of the start ground; the 2 m gap follows. */
  gap1From: 10,
  gap1To: 12,
  /** The 3.5 m gap. */
  gap2From: 24,
  gap2To: 27.5,
  ramp30Foot: 30,
  ramp45Foot: 36,
  plateauHighEnd: 41,
  ramp50Foot: 46,
  ledgeEnd: 51.5,
  stairFoot: 54,
  highStepFrom: 58,
  highStepTo: 61,
  highStepTop: 1.65,
  pit1From: 64,
  pit1To: 74,
  /** The sliding platform's path (center x); its top is at y = 0. */
  sliderFromX: 66,
  sliderToX: 72,
  liftX: 81.25,
  liftBottomY: -0.25,
  liftTopY: 3.75,
  shaftFrom: 80,
  shaftTo: 82.5,
  exitTop: 4,
  exitTo: 86,
  circleCenter: { x: 89.5, y: 3, z: 0 },
  circleRadius: 2,
  landingFrom: 93,
  landingTo: 100,
  landingTop: 3,
  capX: 104,
  capTops: [1.5, 3, 4.5],
  wallLeftInner: 110.5,
  wallRightInner: 113,
  goalX: 116,
  bumperX: 117.5,
  binFrom: 119.5,
  binTo: 129.5,
  /** The Level portal to `level.net-yard` (M10 §14.2), in front of the end wall. */
  portalX: 140,
  /** Right end of the course (the end wall). */
  endX: 144,
} as const;

/** Options of {@link platformerCourse}. */
export interface PlatformerCourseOptions {
  /** Sleeping toy blocks in the bin (PERF check). Default 200. */
  readonly blocks?: number;
}

const GROUND_BOTTOM = -1.5;

/** The static pieces, left to right. */
function staticPieces(): SpawnData[] {
  const c = COURSE;
  return [
    span(-7, -6, GROUND_BOTTOM, 8, { color: "dark-wood", name: "startWall" }),
    span(-6, c.gap1From, GROUND_BOTTOM, 0, {
      color: "felt-grass",
      family: "felt",
      name: "ground1",
    }),
    span(c.gap1To, c.gap2From, GROUND_BOTTOM, 0, {
      color: "felt-grass",
      family: "felt",
      name: "ground2",
    }),
    span(c.gap2To, c.pit1From, GROUND_BOTTOM, 0, {
      color: "felt-grass",
      family: "felt",
      name: "ground3",
    }),
    // Slopes: 30° and 45° walk up to two plateaus; the 50° ramp blocks, its ledge needs a jump.
    ramp({ x: c.ramp30Foot, y: 0, z: 0 }, { angleDeg: 30, rise: 1.5, name: "ramp30" }),
    span(c.ramp30Foot + 1.5 / Math.tan(Math.PI / 6), c.ramp45Foot, 0, 1.5, { name: "plateauLow" }),
    ramp({ x: c.ramp45Foot, y: 1.5, z: 0 }, { angleDeg: 45, rise: 1.5, name: "ramp45" }),
    span(c.ramp45Foot + 1.5, c.plateauHighEnd, 0, 3, { name: "plateauHigh" }),
    ramp({ x: c.ramp50Foot, y: 0, z: 0 }, {
      angleDeg: 50,
      rise: 1.5,
      color: "tomato",
      name: "ramp50",
    }),
    span(c.ramp50Foot + 1.5 / Math.tan((50 * Math.PI) / 180), c.ledgeEnd, 0, 1.5, {
      name: "ledge50",
    }),
    // Steps: four 0.3 m steps, a landing, then a 0.45 m step that blocks walking.
    span(c.stairFoot, c.stairFoot + 0.6, 0, 0.3, { color: "sky-blue", name: "step1" }),
    span(c.stairFoot + 0.6, c.stairFoot + 1.2, 0, 0.6, { color: "sky-blue", name: "step2" }),
    span(c.stairFoot + 1.2, c.stairFoot + 1.8, 0, 0.9, { color: "sky-blue", name: "step3" }),
    span(c.stairFoot + 1.8, c.highStepFrom, 0, 1.2, { color: "sky-blue", name: "step4" }),
    span(c.highStepFrom, c.highStepTo, 0, c.highStepTop, { color: "lavender", name: "highStep" }),
    // Moving platforms: a pit under the slider, the lift shaft, the circling platform's pit.
    span(c.pit1From, c.pit1To, -2.5, -1, { color: "soil", family: "clay", name: "pitFloor" }),
    span(c.pit1To, c.shaftFrom, GROUND_BOTTOM, 0, {
      color: "felt-grass",
      family: "felt",
      name: "ground4",
    }),
    span(c.shaftFrom - 1, c.shaftFrom, 1.5, 10, { color: "dark-wood", name: "shaftWallLeft" }),
    span(c.shaftFrom, c.shaftTo, -2.5, -0.5, { color: "soil", family: "clay", name: "shaftFloor" }),
    span(c.shaftTo, c.exitTo, -2.5, c.exitTop, { color: "dark-wood", name: "liftExit" }),
    span(c.exitTo, c.landingFrom, GROUND_BOTTOM, 0, {
      color: "soil",
      family: "clay",
      name: "circlePit",
    }),
    span(c.landingFrom, c.landingTo, GROUND_BOTTOM, c.landingTop, { name: "landing" }),
    span(c.landingTo, c.endX, GROUND_BOTTOM, 0, {
      color: "felt-grass",
      family: "felt",
      name: "ground5",
    }),
    // Wall-jump shaft: two 10 m walls 2.5 m apart, open below 1.5 m so the course passes under.
    span(c.wallLeftInner - 0.5, c.wallLeftInner, 1.5, 11.5, {
      color: "dark-wood",
      name: "wallLeft",
    }),
    span(c.wallRightInner, c.wallRightInner + 0.5, 1.5, 11.5, {
      color: "dark-wood",
      name: "wallRight",
    }),
    // Toy bin: a low left wall to hop over, a tall right wall.
    span(c.binFrom - 0.5, c.binFrom, 0, 1.2, { color: "tomato", family: "vinyl", name: "binLeft" }),
    span(c.binTo, c.binTo + 0.5, 0, 2.5, { color: "tomato", family: "vinyl", name: "binRight" }),
    span(c.endX - 1, c.endX, 0, 8, { color: "dark-wood", name: "endWall" }),
  ];
}

/** The moving and one-way platforms. */
function platforms(): SpawnData[] {
  const c = COURSE;
  return [
    movingPlatform({
      name: "slider",
      size: { x: 3, y: 0.5, z: 3 },
      points: [{ x: c.sliderFromX, y: -0.25, z: 0 }, { x: c.sliderToX, y: -0.25, z: 0 }],
      speed: 2,
      mode: "pingPong",
      pauseSeconds: 0.5,
    }),
    movingPlatform({
      name: "lift",
      size: { x: c.shaftTo - c.shaftFrom, y: 0.5, z: 3 },
      points: [{ x: c.liftX, y: c.liftBottomY, z: 0 }, { x: c.liftX, y: c.liftTopY, z: 0 }],
      speed: 1.5,
      mode: "pingPong",
      pauseSeconds: 1, // time to step on and off
      oneWay: true,
      shape: "box",
      color: "coral",
    }),
    movingPlatform({
      name: "circler",
      size: { x: 2, y: 0.4, z: 3 },
      points: circlePoints(c.circleCenter, c.circleRadius, 8),
      speed: 1.5,
      mode: "loop",
      ease: "linear",
      pauseSeconds: 0,
      color: "mint",
    }),
    oneWay(c.capX, c.capTops[0], 3, { name: "capLow" }),
    oneWay(c.capX, c.capTops[1], 3, { name: "capMid" }),
    oneWay(c.capX, c.capTops[2], 3, { name: "capHigh" }),
  ];
}

/** Gears along the scripted path, the goal, the bumper. */
function pickupsAndTriggers(): SpawnData[] {
  const c = COURSE;
  return [
    gear("courseGear1", { x: (c.gap1From + c.gap1To) / 2, y: 1.6, z: 0 }),
    gear("courseGear2", { x: c.plateauHighEnd - 2, y: 3.6, z: 0 }),
    gear("courseGear3", { x: c.ledgeEnd - 2, y: 2.1, z: 0 }),
    gear("courseGear4", { x: c.shaftTo + 1.5, y: c.exitTop + 0.6, z: 0 }),
    gear("courseGear5", { x: c.landingFrom + 3, y: c.landingTop + 0.6, z: 0 }),
    gear("courseGear6", { x: c.capX, y: c.capTops[2] + 0.6, z: 0 }),
    gear("courseGear7", { x: (c.wallLeftInner + c.wallRightInner) / 2, y: 4, z: 0 }),
    ...goalFlag({ x: c.goalX, y: 0, z: 0 }),
    // M10 §14.2: the way into the authority yard (a Level document); sends the atSpawnPoint Player.
    triggerZone("netYardPortal", { x: c.portalX, y: 1, z: 0 }, { x: 1, y: 2, z: 3 }, {
      levelPortal: { level: "level.net-yard" },
      mesh: {
        shape: "roundedBox",
        size: { x: 0.3, y: 2, z: 2 },
        color: "lavender",
        family: "vinyl",
      },
    }),
    triggerZone("bumper", { x: c.bumperX, y: 0.2, z: 0 }, { x: 1, y: 0.4, z: 3 }, {
      bumper: { center: { x: (c.binFrom + c.binTo) / 2, y: 0.3, z: 0 }, radius: 6, impulse: 3 },
      mesh: {
        shape: "cylinder",
        size: { x: 0.9, y: 0.2, z: 0.9 },
        color: "hazard",
        family: "vinyl",
      },
    }),
  ];
}

/** `count` sleeping toy blocks in the bin: 16 columns × 5 lanes per layer, bottom layer first. */
function binBlocks(count: number): SpawnData[] {
  const spacing = TOY_BLOCK_SIZE + 0.05;
  const lanes = [-1.1, -0.55, 0, 0.55, 1.1];
  const columns = 16;
  const pieces: SpawnData[] = [];
  for (let i = 0; i < count; i++) {
    const column = i % columns;
    const lane = Math.floor(i / columns) % lanes.length;
    const layer = Math.floor(i / (columns * lanes.length));
    pieces.push(toyBlock({
      x: COURSE.binFrom + 0.5 + column * spacing,
      y: TOY_BLOCK_SIZE / 2 + 0.002 + layer * (TOY_BLOCK_SIZE + 0.004),
      z: lanes[lane],
    }, i));
  }
  return pieces;
}

/** Level "platformerCourse" (sideScroller): every PHY-09..PHY-14 feature on one lane. */
export function platformerCourse(options: PlatformerCourseOptions = {}): LevelDefinition {
  const blocks = options.blocks ?? 200;
  return defineLevel({
    name: "platformerCourse",
    doc:
      "Side-scroller course: gaps, slopes, steps, moving and one-way platforms, a wall-jump shaft, a toy bin.",
    perspective: "sideScroller",
    entities: [...staticPieces(), ...platforms(), ...pickupsAndTriggers(), ...binBlocks(blocks)],
    setup(world) {
      const player = world.spawn({
        name: { value: "player" },
        transform: { position: { x: 0, y: 0.5, z: 0 } },
        mesh: {
          shape: "capsule",
          size: { x: 0.6, y: 1, z: 0.6 },
          color: "hero-primary",
          family: "vinyl",
        },
        characterController: { movement: { mode: "platformer" } },
        playerInput: {},
        // M10 §14.2: the net-yard portal sends this Entity (a code Level without Spawn Points keeps it).
        atSpawnPoint: {},
        // Visual Components only (M03 §13.2): outside the State Hash, so the M02 recordings stay valid.
        squash: {},
        lean: {},
        readability: { role: "player" },
        respawn: { position: { x: 0, y: 0.5, z: 0 } },
      });
      world.spawn({
        name: { value: "camera" },
        camera: {
          follow: player.id,
          rig: "sideScroller",
          bounds: { min: { x: -6, y: -1, z: 0 }, max: { x: COURSE.endX - 1, y: 14, z: 0 } },
        },
      });
      const shaftCamera = world.spawn({
        name: { value: "shaftCamera" },
        camera: {
          follow: player.id,
          rig: "sideScroller",
          active: false,
          priority: 1,
          bounds: {
            min: { x: COURSE.wallLeftInner - 3.5, y: 0, z: 0 },
            max: { x: COURSE.wallRightInner + 3.5, y: 14, z: 0 },
          },
        },
      });
      const shaftMiddle = (COURSE.wallLeftInner + COURSE.wallRightInner) / 2;
      world.spawn(
        triggerZone("shaftZone", { x: shaftMiddle, y: 6, z: 0 }, { x: 3.5, y: 12, z: 3 }, {
          cameraZone: { camera: shaftCamera.id },
        }),
      );
    },
  });
}
