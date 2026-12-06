/**
 * Example "logic-wiring" (GPK-04): Signals are named booleans of the Level, wired with plain data.
 *
 * - The lever (`signalSwitch` + `interactable`) toggles Signal `lever`.
 * - The pressure plate (`pressurePlate` on a sensor) is on while the Player or the crate stands on
 *   it: Signal `plate`.
 * - A `signalGate` with `op: "or"` turns `doorOpen` on when either is on.
 * - The door (`signalMover`) slides up while `doorOpen` is on.
 * - A `signalTimer` in `repeat` mode blinks Signal `blink` while the door is open; the example's own
 *   System {@link blinkLamp} reads it from the `signals` Resource and lights the lamp.
 *
 * @module
 */

import { defineLevel, definePlugin, defineSystem } from "@toyart/engine";
import { defineExample } from "../define_example.ts";
import { block, ground, spawnPlayer } from "../example_scene.ts";

/** The lamp's colours while `blink` is off and on. */
export const BLINK_COLORS = { off: "cream", on: "sunflower" } as const;
/** How far the door slides up when open (m). */
export const DOOR_RISE_M = 2.2;

/** Lights the lamp from Signal `blink` (a Game System reading the `signals` Resource). */
const blinkLamp = defineSystem({
  doc: "Colours the lamp from the blink Signal.",
  phase: "postTick",
  after: ["kitSignals.evaluate"],
  run(world) {
    const lamp = world.findByName("lamp");
    if (lamp?.mesh === undefined) return;
    lamp.mesh.color = world.resource("signals").get("blink") ? BLINK_COLORS.on : BLINK_COLORS.off;
  },
});

/** The example: lever and plate open a door through an "or" gate; a timer blinks a lamp. */
export const logicWiringExample = defineExample({
  name: "logic-wiring",
  titleKey: "examples.logic-wiring",
  doc: "Pull the lever (interact) or push the crate onto the plate to open the door.",
  plugins: [
    definePlugin({
      name: "logicWiringExample",
      doc: "Logic wiring example: the lamp shows the blink Signal.",
      systems: { blink: blinkLamp },
    }),
  ],
  level: defineLevel({
    name: "logicWiring",
    perspective: "topDown",
    entities: [
      ground(18, 14),
      // Back wall with a 2 m gap the door fills.
      block("wallLeft", { x: -5, y: 1, z: -3 }, { x: 8, y: 2, z: 0.4 }),
      block("wallRight", { x: 5, y: 1, z: -3 }, { x: 8, y: 2, z: 0.4 }),
      {
        name: { value: "door" },
        transform: { position: { x: 0, y: 1, z: -3 } },
        mesh: { shape: "roundedBox", size: { x: 2, y: 2, z: 0.3 }, color: "tomato" },
        rigidBody: { kind: "kinematicPosition" },
        collider: { shape: { kind: "box", size: { x: 2, y: 2, z: 0.3 } } },
        signalMover: { signal: "doorOpen", offset: { x: 0, y: DOOR_RISE_M, z: 0 }, speedMps: 3 },
      },
      {
        name: { value: "lever" },
        transform: { position: { x: -4, y: 0.5, z: 1 } },
        mesh: { shape: "cylinder", size: { x: 0.2, y: 1, z: 0.2 }, color: "sky-blue" },
        signalSwitch: { signal: "lever", mode: "toggle" },
        interactable: { rangeM: 1.6, offset: { x: 0, y: 0.9, z: 0 } },
      },
      {
        name: { value: "plate" },
        transform: { position: { x: 4, y: 0.05, z: 1 } },
        mesh: { shape: "box", size: { x: 1.4, y: 0.1, z: 1.4 }, color: "mint", family: "felt" },
        collider: {
          shape: { kind: "box", size: { x: 1.4, y: 0.6, z: 1.4 } },
          sensor: true,
          layer: "trigger",
        },
        pressurePlate: { signal: "plate", layers: ["player", "prop"] },
      },
      {
        name: { value: "crate" },
        transform: { position: { x: 4, y: 0.5, z: 4 } },
        mesh: { shape: "roundedBox", size: { x: 1, y: 1, z: 1 }, color: "wood", family: "wood" },
        rigidBody: {},
        collider: { shape: { kind: "box", size: { x: 1, y: 1, z: 1 } }, layer: "prop" },
      },
      {
        name: { value: "gate" },
        signalGate: { inputs: ["lever", "plate"], op: "or", output: "doorOpen" },
      },
      {
        name: { value: "blinker" },
        // repeat: on and off every periodS while doorOpen is on, starting delayS after it rose.
        signalTimer: {
          input: "doorOpen",
          output: "blink",
          mode: "repeat",
          delayS: 0,
          periodS: 0.5,
        },
      },
      {
        name: { value: "lamp" },
        transform: { position: { x: 1.6, y: 2.4, z: -2.7 } },
        mesh: { shape: "sphere", size: { x: 0.4, y: 0.4, z: 0.4 }, color: BLINK_COLORS.off },
      },
    ],
    setup(world) {
      spawnPlayer(world, { position: { x: 0, y: 0.5, z: 4 } });
    },
  }),
});
