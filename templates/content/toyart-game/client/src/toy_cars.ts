/**
 * Toy cars: `prefab.toy-car` drives around a circle (Component `toyCar`), moved by the System
 * `roamCars`. The car is a `kinematicPosition` body, so writing its `transform` in the Tick moves it
 * and it pushes dynamic toys out of the way.
 *
 * In a Room the car is a networked Entity simulated by one Player (`networked { delegated }`, the
 * lowest round-trip time). Every other client has it as a remote copy (`netRemote`) that follows the
 * server's Snapshots, so `roamCars` skips `netRemote` Entities. The angle on the circle is derived
 * from the car's position each Tick, so a client that takes over the car continues where the
 * previous one left it.
 *
 * @module
 */

import { type ComponentData, defineComponent, defineSystem, field, quat } from "@toyart/engine";

/** "toyCar": drive around a circle in the x/z plane. */
export const ToyCar = defineComponent("toyCar", {
  doc: "A toy car driving around a circle (System game.roamCars). Needs a kinematicPosition body.",
  fields: {
    centerX: field.number({ default: 0, unit: "m", doc: "x of the circle's centre." }),
    centerZ: field.number({ default: 0, unit: "m", doc: "z of the circle's centre." }),
    radius: field.number({ default: 1.5, min: 0.1, unit: "m", doc: "The circle's radius." }),
    speed: field.number({
      default: 1.5,
      unit: "m/s",
      doc: "Driving speed; negative drives clockwise (seen from above).",
    }),
  },
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    toyCar: ComponentData<typeof ToyCar>;
  }
}

/** Tick: every car this client simulates moves along its circle. */
export const roamCars = defineSystem({
  doc:
    "Drives every toyCar around its circle; remote copies (netRemote) follow their Owner instead.",
  queries: { cars: { with: ["toyCar", "transform"] } },
  run(_world, { queries, dt }) {
    const cars = queries.cars.entities; // index loop: allocation-free
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (car.netRemote !== undefined) continue; // another Player drives it
      const loop = car.toyCar;
      const position = car.transform.position;
      const angle = Math.atan2(position.z - loop.centerZ, position.x - loop.centerX) +
        (loop.speed / loop.radius) * dt;
      position.x = loop.centerX + Math.cos(angle) * loop.radius;
      position.z = loop.centerZ + Math.sin(angle) * loop.radius;
      // Face along the circle: the tangent direction (yaw 0 faces -Z).
      const tx = -Math.sin(angle) * Math.sign(loop.speed);
      const tz = Math.cos(angle) * Math.sign(loop.speed);
      quat.fromYaw(car.transform.rotation, Math.atan2(-tx, -tz));
    }
  },
});
