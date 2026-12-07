/**
 * The Renderer's Device Loss coordinator (REN-29; M18 contract §9.1, §9.4): a loss emits
 * `renderDeviceLost`, loads the recovery chunk and recreates the backend; the new backend's first
 * Frame emits `renderDeviceRestored` and settles `__toyart.loseDevice()`; a failing recovery
 * reaches the engine's listener with TAE2018.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { World } from "@toyart/core";
import { type DeviceLossContext, DeviceLossCoordinator } from "./device_loss_coordinator.ts";

interface FakeContext extends DeviceLossContext {
  readonly emitted: [string, unknown][];
  readonly created: string[];
  failCreate: boolean;
}

function fakeContext(coordinator: DeviceLossCoordinator): FakeContext {
  const emitted: [string, unknown][] = [];
  const canvas = {} as HTMLCanvasElement;
  const context: FakeContext = {
    emitted,
    created: [],
    failCreate: false,
    world: {
      events: { emit: (name: string, data: unknown) => emitted.push([name, data]) },
    } as unknown as World,
    detach: () => ({ backend: "webgpu", canvas }),
    create: (_canvas, backend) => {
      context.created.push(backend);
      return context.failCreate ? Promise.reject(new Error("no adapter")) : Promise.resolve();
    },
    simulate: () => {
      coordinator.lost("simulated", true, null);
      return true;
    },
  };
  return context;
}

/** Lets the recovery chunk load and the fake backend's creation settle. */
async function settle(until: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 200 && !until(); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

Deno.test("device loss: lost event, recovery, restored on the first Frame; loseDevice resolves", async () => {
  let now = 1000;
  const coordinator = new DeviceLossCoordinator(() => now);
  const context = fakeContext(coordinator);
  coordinator.attach(context);
  const result = coordinator.simulate();
  assertEquals(coordinator.losses, 1);
  assert(coordinator.recovering);
  assertEquals(context.emitted[0], ["renderDeviceLost", { reason: "simulated", simulated: true }]);
  await settle(() => context.created.length > 0);
  assertEquals(context.created, ["webgpu"]);
  assert(coordinator.recovering, "recovering until the new backend draws");
  now = 1250;
  coordinator.frameDrawn();
  assertEquals(coordinator.recovering, false);
  assertEquals(context.emitted[1], ["renderDeviceRestored", { ms: 250 }]);
  assertEquals(await result, { restored: true, ms: 250 });
  coordinator.frameDrawn(); // later Frames change nothing
  assertEquals(context.emitted.length, 2);
});

Deno.test("device loss: a failed recovery reaches the engine's listener with TAE2018", async () => {
  const coordinator = new DeviceLossCoordinator(() => 0);
  const context = fakeContext(coordinator);
  context.failCreate = true;
  coordinator.attach(context);
  const failures: Error[] = [];
  coordinator.onRecoveryFailed((error) => failures.push(error));
  const result = await coordinator.simulate();
  assertEquals(result.restored, false);
  assertEquals(failures.map((error) => (error as Error & { code: string }).code), ["TAE2018"]);
  assert(coordinator.recovering, "drawing stays stopped");
});

Deno.test("device loss: loseDevice without a running backend resolves at once", async () => {
  const coordinator = new DeviceLossCoordinator(() => 0);
  assertEquals(await coordinator.simulate(), { restored: false, ms: 0 });
});
