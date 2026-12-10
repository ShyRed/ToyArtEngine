import { assert, assertEquals, assertRejects, assertStrictEquals } from "@std/assert";
import { SceneCompileLock, sceneCompileLock } from "./scene_compile_lock.ts";

/** A compile that records its start and end and finishes when `finish` is called. */
function controlledCompile(log: string[], name: string) {
  let finish!: () => void;
  const done = new Promise<void>((resolve) => finish = resolve);
  return {
    finish: () => finish(),
    compile: async () => {
      log.push(`${name} start`);
      await done;
      log.push(`${name} end`);
    },
  };
}

Deno.test("a second compile starts only after the first settled (no interleaved compiles)", async () => {
  const lock = new SceneCompileLock();
  const log: string[] = [];
  const first = controlledCompile(log, "first");
  const second = controlledCompile(log, "second");
  const firstRun = lock.run(first.compile);
  const secondRun = lock.run(second.compile);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assertEquals(log, ["first start"]);
  first.finish();
  await firstRun;
  second.finish();
  await secondRun;
  assertEquals(log, ["first start", "first end", "second start", "second end"]);
});

Deno.test("busy holds from the request until the last compile settled (render.draw skips then)", async () => {
  const lock = new SceneCompileLock();
  assertEquals(lock.busy, false);
  const compile = controlledCompile([], "only");
  const run = lock.run(compile.compile);
  assertEquals(lock.busy, true, "busy before the compile starts (it starts in a new task)");
  await new Promise((resolve) => setTimeout(resolve, 5));
  assertEquals(lock.busy, true, "busy while the compile yields");
  compile.finish();
  await run;
  assertEquals(lock.busy, false);
});

Deno.test("the caller's synchronous warm-up after `await compile()` runs before a queued compile", async () => {
  const lock = new SceneCompileLock();
  const log: string[] = [];
  const caller = (async () => {
    await lock.run(() => Promise.resolve());
    log.push("warm-up render"); // e.g. the Level warm-up's hidden Frames
  })();
  const queued = lock.run(() => {
    log.push("queued compile");
    return Promise.resolve();
  });
  await Promise.all([caller, queued]);
  assertEquals(log, ["warm-up render", "queued compile"]);
});

Deno.test("a failed compile rejects its caller and never blocks the next", async () => {
  const lock = new SceneCompileLock();
  const failed = lock.run(() => Promise.reject(new Error("compile failed")));
  let ran = false;
  const next = lock.run(() => {
    ran = true;
    return Promise.resolve();
  });
  await assertRejects(() => failed, Error, "compile failed");
  await next;
  assert(ran);
  assertEquals(lock.busy, false);
});

Deno.test("idle() resolves once nothing runs or waits", async () => {
  const lock = new SceneCompileLock();
  await lock.idle(); // nothing queued
  const compile = controlledCompile([], "only");
  const run = lock.run(compile.compile);
  let idle = false;
  const waiting = lock.idle().then(() => idle = true);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assertEquals(idle, false);
  compile.finish();
  await Promise.all([run, waiting]);
  assert(idle);
});

Deno.test("completed counts finished compiles, failed ones too (M24 scene-compiles)", async () => {
  const lock = new SceneCompileLock();
  const compile = controlledCompile([], "ok");
  const run = lock.run(compile.compile);
  const failed = lock.run(() => Promise.reject(new Error("shader error")));
  assertEquals([lock.busy, lock.completed], [true, 0]);
  compile.finish();
  await run;
  await assertRejects(() => failed);
  await lock.idle();
  assertEquals([lock.busy, lock.completed], [false, 2]);
});

Deno.test("a compile its caller awaits (queueWork: false) serializes and holds the draw, but is no queue work", async () => {
  const lock = new SceneCompileLock();
  const log: string[] = [];
  const background = controlledCompile(log, "quality switch");
  const capture = controlledCompile(log, "capture");
  const backgroundRun = lock.run(background.compile);
  const captureRun = lock.run(capture.compile, { queueWork: false });
  assertEquals([lock.busy, lock.queuePending, lock.completed], [true, 1, 0]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  background.finish();
  await backgroundRun;
  // The background compile counted; the capture's compile still holds the draw while it runs.
  assertEquals([lock.busy, lock.queuePending, lock.completed], [true, 0, 1]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assertEquals(log, ["quality switch start", "quality switch end", "capture start"]);
  capture.finish();
  await captureRun;
  assertEquals([lock.busy, lock.queuePending, lock.completed], [false, 0, 1]);
});

Deno.test("a failed compile with queueWork: false leaves the queue counts alone", async () => {
  const lock = new SceneCompileLock();
  await assertRejects(() =>
    lock.run(() => Promise.reject(new Error("shader error")), { queueWork: false })
  );
  assertEquals([lock.busy, lock.queuePending, lock.completed], [false, 0, 0]);
});

Deno.test("sceneCompileLock keeps one lock per renderer", () => {
  const a = {};
  const b = {};
  assertStrictEquals(sceneCompileLock(a), sceneCompileLock(a));
  assert(sceneCompileLock(a) !== sceneCompileLock(b));
});
