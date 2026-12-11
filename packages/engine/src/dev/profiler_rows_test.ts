/**
 * The profiler panel's rows (M22 §12.2; DEV-08, §8.4 of the M01 contract, §10.4 of the M02
 * contract) and the debug keys (F3 profiler, F4 physics debug view), plus the M03 rows (quality,
 * style, programs; §12.6), the M09 network rows (§11.5) and the M22 work row. The DOM part is
 * covered by `panels/profiler_panel_test.ts` and `apps/sandbox/e2e/hello.e2e.ts`, which reads
 * `[data-toyart-overlay-backend]`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { NetClient } from "@toyart/net";
import { createFakeRealtimeRig } from "@toyart/net/testing";
import { offlineGameRoom, RealtimeGameRoom } from "../net/game_room.ts";
import { debugKey } from "./debug_overlay.ts";
import {
  backendLabel,
  netRows,
  overlayNet,
  overlayRows,
  type OverlaySnapshot,
  passesLabel,
  pendingWorkQueues,
  profileLabel,
  qualityLabel,
  styleLabel,
  workLabel,
} from "./profiler_rows.ts";

const snapshot: OverlaySnapshot = {
  fps: 59.6,
  frameMs: 16.78,
  ticksLastFrame: 1,
  droppedTicks: 0,
  backend: "webgl2",
  entities: 9,
  drawCalls: 14,
  triangles: 10725,
  passes: [
    { name: "scene", drawCalls: 9, triangles: 9000, materials: 4 },
    { name: "shadow[0]", drawCalls: 4, triangles: 1700, materials: 1 },
    { name: "post", drawCalls: 1, triangles: 25, materials: 1 },
  ],
  physics: { bodies: 203, awakeBodies: 12, characters: 2, stepMs: 0.4249 },
  heapMb: 10.06,
  quality: { level: "high", auto: true, switching: false },
  style: { blend: { diorama: 0.7, storybook: 0.3 }, layers: 2, transitioning: true },
  programs: 38,
  rebuilds: 0,
  net: null,
  profile: null,
  work: [],
};

Deno.test("the overlay shows the §8.4 values in order", () => {
  assertEquals(overlayRows(snapshot), [
    { key: "fps", label: "FPS", value: "60" },
    { key: "frame-ms", label: "Frame", value: "16.8 ms" },
    { key: "ticks", label: "Ticks", value: "1" },
    { key: "dropped", label: "Dropped", value: "0" },
    { key: "backend", label: "Backend", value: "WebGL2" },
    { key: "entities", label: "Entities", value: "9" },
    { key: "draw-calls", label: "Draw calls", value: "14" },
    { key: "triangles", label: "Triangles", value: "10725" },
    { key: "passes", label: "Passes", value: "scene 9 · shadow[0] 4 · post 1" },
    { key: "bodies", label: "Bodies", value: "12 / 203" },
    { key: "characters", label: "Characters", value: "2" },
    { key: "physics-ms", label: "Physics", value: "0.42 ms" },
    { key: "heap", label: "JS heap", value: "10.1 MB" },
    { key: "quality", label: "Quality", value: "high (auto)" },
    {
      key: "style",
      label: "Style",
      value: "diorama 0.70 · storybook 0.30 · 2 layers · transitioning",
    },
    { key: "programs", label: "Programs", value: "38 programs · 0 rebuilds" },
    { key: "profile", label: "Profile", value: "profile off" },
    { key: "work", label: "Work", value: "idle" },
  ]);
});

Deno.test("M18 §5.2: the profile line while profiling", () => {
  const profile = { simulationMs: 1.23, renderCpuMs: 3.36, gpuMs: 5.6, scale: 0.8, quality: "low" };
  assertEquals(
    overlayRows({ ...snapshot, profile: profile as never }).at(-2)?.value,
    "sim 1.2 · render 3.4 · gpu 5.6 ms · res 0.8 · low",
  );
  assertEquals(
    profileLabel({ ...profile, gpuMs: null, scale: 1, quality: "high" }),
    "sim 1.2 · render 3.4 · gpu – ms · res 1.0 · high",
  );
});

Deno.test("M03 rows: quality while switching, a plain style, rebuilds (§12.6)", () => {
  assertEquals(
    qualityLabel({ level: "medium", auto: false, switching: true }),
    "medium · switching",
  );
  assertEquals(qualityLabel({ level: "low", auto: false, switching: false }), "low");
  assertEquals(
    styleLabel({ blend: { storybook: 1 }, layers: 0, transitioning: false }),
    "storybook 1.00",
  );
  assertEquals(
    styleLabel({ blend: { diorama: 1 }, layers: 1, transitioning: false }),
    "diorama 1.00 · 1 layer",
  );
  const rows = overlayRows({ ...snapshot, style: null, programs: 77, rebuilds: 3 });
  assertEquals(rows.map((row) => row.key).includes("style"), false);
  assertEquals(rows.at(-3), {
    key: "programs",
    label: "Programs",
    value: "77 programs · 3 rebuilds",
  });
});

Deno.test("the physics rows exist only with a physics Resource", () => {
  const keys = overlayRows({ ...snapshot, physics: null }).map((row) => row.key);
  assertEquals(keys.includes("bodies"), false);
  assertEquals(keys.includes("physics-ms"), false);
});

Deno.test("F3 toggles the overlay, F4 the physics debug view; other keys are ignored", () => {
  assertEquals(debugKey({ code: "F3", key: "F3" }), "F3");
  assertEquals(debugKey({ code: "F4" }), "F4");
  assertEquals(debugKey({ key: "F4" }), "F4");
  assertEquals(debugKey({ code: "KeyF", key: "f" }), null);
});

Deno.test("the heap row exists only where performance.memory does", () => {
  const rows = overlayRows({ ...snapshot, heapMb: null });
  assertEquals(rows.map((row) => row.key).includes("heap"), false);
});

Deno.test("backend labels", () => {
  assertEquals(backendLabel("webgpu"), "WebGPU");
  assertEquals(backendLabel("webgl2"), "WebGL2");
  assertEquals(backendLabel("none"), "none");
});

Deno.test("M09 §11.5: the net rows follow the M03 rows only with a realtime client", () => {
  assertEquals(overlayRows(snapshot).some((row) => row.key === "net"), false);
  const net = {
    status: "connected",
    encoding: "msgpack",
    joinCode: "AB2C",
    players: 2,
    rttMs: 34.4,
    jitterMs: 3.2,
    inBytesPerSecond: 1234,
    outBytesPerSecond: 812,
    lossPercent: 2,
  };
  const rows = overlayRows({ ...snapshot, net });
  assertEquals(rows.slice(-6, -2), [
    { key: "net", label: "Net", value: "connected · msgpack · AB2C · 2 Players" },
    { key: "rtt", label: "RTT", value: "34 ± 3 ms" },
    { key: "bandwidth", label: "Bandwidth", value: "1.2 in / 0.8 out kB/s" },
    { key: "loss", label: "Loss", value: "2.0 %" },
  ]);
  assertEquals(
    netRows({ ...net, status: "connecting", joinCode: null, players: 0, rttMs: Number.NaN })
      .slice(0, 2).map((row) => row.value),
    ["connecting · msgpack · no Room", "–"],
  );
  assertEquals(netRows({ ...net, players: 1 })[0].value, "connected · msgpack · AB2C · 1 Player");
});

Deno.test("M09 §11.5: an offline game.room has no realtime client, so no net rows", async () => {
  assertEquals(overlayNet(undefined), null);
  assertEquals(overlayNet(offlineGameRoom()), null);
  const room = new RealtimeGameRoom({
    client: createFakeRealtimeRig().client(),
    join: "manual",
    joinCode: null,
    currentLevel: () => "level.room",
  });
  assert(overlayNet(room) !== null, "rows while the client may still connect");
  // No Game server answered the restore: the room goes offline (begin() reads no net then).
  await room.begin({} as NetClient, Promise.resolve("unavailable"));
  assertEquals(room.status, "offline");
  assertEquals(room.realtime, null);
  assertEquals(overlayNet(room), null);
  room.dispose();
});

Deno.test("M24 §4.3: the pass row lists passes largest first, or none", () => {
  assertEquals(passesLabel([]), "none");
  assertEquals(
    passesLabel([
      { name: "scene", drawCalls: 140, triangles: 0, materials: 0 },
      { name: "outline", drawCalls: 12, triangles: 0, materials: 0 },
    ]),
    "scene 140 · outline 12",
  );
});

Deno.test("M22 §12.2: the work row lists the Work Queues with pending items, or idle", () => {
  const queue = (name: string, pending: number) => ({
    name,
    pending: () => pending,
    completed: () => 0,
    whenIdle: () => Promise.resolve(),
  });
  const work = { list: () => [queue("texture-bakes", 3), queue("toy-figures", 0), queue("x", 1)] };
  assertEquals(pendingWorkQueues(work), [
    { name: "texture-bakes", pending: 3 },
    { name: "x", pending: 1 },
  ]);
  assertEquals(pendingWorkQueues(undefined), []);
  assertEquals(workLabel(pendingWorkQueues(work)), "texture-bakes 3 · x 1");
  assertEquals(workLabel([]), "idle");
});
