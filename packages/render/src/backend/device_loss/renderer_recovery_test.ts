/**
 * Device Loss Recovery with a fake backend (REN-29; M18 contract §9.2, §19.2): detach, wait,
 * create on the same backend kind; TAE2019 for the 4th loss within 60 s; TAE2018 when the new
 * backend fails; a loss during a recovery joins it.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { ToyArtError } from "@toyart/core";
import {
  DEVICE_LOSS_WINDOW_MS,
  type LostBackend,
  type RecoveryHost,
  RendererRecovery,
} from "./renderer_recovery.ts";

interface FakeCanvas {
  readonly id: number;
}

class FakeHost implements RecoveryHost<FakeCanvas> {
  time = 0;
  installed: { canvas: FakeCanvas; backend: string } | null = null;
  backend: "webgpu" | "webgl2" = "webgpu";
  readonly errors: ToyArtError[] = [];
  readonly calls: string[] = [];
  failCreate = false;
  attached = true;
  #canvas: FakeCanvas = { id: 1 };

  now(): number {
    return this.time;
  }
  detach(restored: Promise<void> | null): LostBackend<FakeCanvas> | null {
    this.calls.push("detach");
    if (!this.attached) return null;
    this.installed = null;
    return { backend: this.backend, canvas: this.#canvas, restored };
  }
  waitForCanvas(lost: LostBackend<FakeCanvas>): Promise<FakeCanvas> {
    this.calls.push("wait");
    return Promise.resolve(lost.canvas);
  }
  create(canvas: FakeCanvas, backend: "webgpu" | "webgl2"): Promise<void> {
    this.calls.push(`create ${backend}`);
    if (this.failCreate) return Promise.reject(new Error("adapter gone"));
    this.installed = { canvas, backend };
    return Promise.resolve();
  }
  failed(error: ToyArtError): void {
    this.errors.push(error);
  }
}

Deno.test("recovery: detaches, waits for the canvas and creates the same backend kind", async () => {
  const host = new FakeHost();
  host.backend = "webgl2";
  const recovery = new RendererRecovery(host);
  const done = recovery.handleLoss();
  assertEquals(recovery.state, "recovering");
  assertEquals(await done, true);
  assertEquals(recovery.state, "idle");
  assertEquals(host.calls, ["detach", "wait", "create webgl2"]);
  assertEquals(host.installed, { canvas: { id: 1 }, backend: "webgl2" });
  assertEquals(host.errors, []);
});

Deno.test("recovery: the 4th loss within 60 s fails with TAE2019; older losses leave the window", async () => {
  const host = new FakeHost();
  const recovery = new RendererRecovery(host);
  for (let loss = 0; loss < 3; loss++) {
    host.time = loss * 10_000;
    assertEquals(await recovery.handleLoss(), true);
  }
  host.time = DEVICE_LOSS_WINDOW_MS; // the loss at 0 left the window
  assertEquals(await recovery.handleLoss(), true);
  host.time = DEVICE_LOSS_WINDOW_MS + 1000; // 10 s, 20 s, 60 s, 61 s: four within 60 s
  assertEquals(await recovery.handleLoss(), false);
  assertEquals(recovery.state, "failed");
  assertEquals(host.errors.map((e) => e.code), ["TAE2019"]);
  assertEquals(host.installed, null, "drawing stays stopped");
  assertEquals(await recovery.handleLoss(), false, "a failed recovery stays failed");
  assertEquals(host.errors.length, 1);
});

Deno.test("recovery: a failing new backend reports TAE2018 and stays stopped", async () => {
  const host = new FakeHost();
  host.failCreate = true;
  const recovery = new RendererRecovery(host);
  assertEquals(await recovery.handleLoss(), false);
  assertEquals(recovery.state, "failed");
  assertEquals(host.errors.map((e) => e.code), ["TAE2018"]);
});

Deno.test("recovery: a loss during a recovery joins it; nothing to recover after stop", async () => {
  const host = new FakeHost();
  const recovery = new RendererRecovery(host);
  const first = recovery.handleLoss();
  const second = recovery.handleLoss();
  assertEquals(await first, true);
  assertEquals(await second, true);
  // The joined loss may be the backend being created: the recovery starts over once.
  assertEquals(host.calls, ["detach", "wait", "create webgpu", "detach", "wait", "create webgpu"]);
  host.attached = false;
  assertEquals(await recovery.handleLoss(), false);
  assertEquals(recovery.state, "idle");
});

Deno.test("recovery: a new backend lost while it is created is replaced, not installed dead", async () => {
  const host = new FakeHost();
  const recovery = new RendererRecovery(host);
  let created = 0;
  let joined: Promise<boolean> | null = null;
  const create = host.create.bind(host);
  host.create = (canvas, backend) => {
    created++;
    // The first new backend's watcher reports a loss before prewarm resolves (WebGPU prewarm does
    // not reject on a lost device).
    if (created === 1) joined = recovery.handleLoss();
    return create(canvas, backend);
  };
  assertEquals(await recovery.handleLoss(), true);
  assertEquals(await joined, true);
  assertEquals(created, 2, "a second backend replaced the lost one");
  assertEquals(host.calls.filter((c) => c === "detach").length, 2);
  assertEquals(recovery.state, "idle");
  assertEquals(host.errors, []);
  // Both losses count towards the TAE2019 window.
  assertEquals(await recovery.handleLoss(), true);
  assertEquals(await recovery.handleLoss(), false);
  assertEquals(host.errors.map((e) => e.code), ["TAE2019"]);
});
