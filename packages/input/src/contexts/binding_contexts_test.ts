import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createTestInput } from "../testing/fakes.ts";

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (isToyArtError(error)) return error.code;
    throw error;
  }
  return "none";
}

Deno.test("contexts: the stack starts with gameplay; push returns a release; version counts both", () => {
  const { input } = createTestInput();
  const contexts = input.contexts;
  assertEquals(contexts.stack, ["gameplay"]);
  assertEquals(contexts.top, "gameplay");
  assertEquals([...contexts.names].sort(), ["blocked", "editor", "gameplay", "menu"]);
  const before = contexts.version;
  const release = contexts.push("menu", { reason: "pauseScreen" });
  assertEquals(contexts.stack, ["gameplay", "menu"]);
  assertEquals(contexts.top, "menu");
  assertEquals(contexts.reasons, ["", "pauseScreen"]);
  assertEquals(contexts.version, before + 1);
  release();
  assertEquals(contexts.stack, ["gameplay"]);
  assertEquals(contexts.version, before + 2);
  release();
  assertEquals(contexts.version, before + 2, "a second release is a no-op");
});

Deno.test("contexts: releases may happen in any order; the entry leaves wherever it is", () => {
  const { input } = createTestInput();
  const releaseMenu = input.contexts.push("menu");
  const releaseBlocked = input.contexts.push("blocked");
  const releaseMenu2 = input.contexts.push("menu");
  assertEquals(input.contexts.stack, ["gameplay", "menu", "blocked", "menu"]);
  releaseBlocked();
  assertEquals(input.contexts.stack, ["gameplay", "menu", "menu"]);
  releaseMenu();
  assertEquals(input.contexts.stack, ["gameplay", "menu"]);
  releaseMenu2();
  assertEquals(input.contexts.stack, ["gameplay"]);
});

Deno.test("contexts: TAE3010 for an unknown context and for gameplay, with did-you-mean", () => {
  const { input } = createTestInput();
  assertEquals(code(() => input.contexts.push("gameplay")), "TAE3010");
  const error = assertThrows(() => input.contexts.push("mneu"));
  assert(isToyArtError(error));
  assertEquals(error.code, "TAE3010");
  assert(error.why.includes("menu"), error.why);
  assertEquals(input.contexts.stack, ["gameplay"]);
});

Deno.test("contexts: isActive follows block and pass", () => {
  const { input } = createTestInput({
    contexts: { prompt: { actions: ["interact"], below: "pass" } },
  });
  const contexts = input.contexts;
  assert(contexts.isActive("gameplay"));
  assertEquals(contexts.isActive("menu"), false);
  const releasePrompt = contexts.push("prompt");
  assert(contexts.isActive("prompt"));
  assert(contexts.isActive("gameplay"), "a pass context keeps the one below active");
  const releaseMenu = contexts.push("menu");
  assert(contexts.isActive("menu"));
  assertEquals(contexts.isActive("prompt"), false, "menu blocks");
  assertEquals(contexts.isActive("gameplay"), false);
  releaseMenu();
  releasePrompt();
  assert(contexts.isActive("gameplay"));
});

Deno.test("contexts (I5): a switch releases held gameplay Actions once and suppresses held keys", () => {
  const t = createTestInput();
  const { input } = t;
  input.setButton("Space", true);
  t.frame(1, () => assert(input.pressed("jump")));
  assert(input.held("jump"));
  // Escape pressed: the pause Screen pushes "menu" from a frame phase.
  const release = input.contexts.push("menu");
  let tickReleases = 0;
  t.frame(1, () => {
    if (input.released("jump")) tickReleases += 1;
    assertEquals(input.held("jump"), false);
    assertEquals(input.pressed("menuConfirm"), false, "Space is suppressed");
  });
  assert(input.released("jump"), "Frame view: one released edge");
  assertEquals(input.held("jump"), false);
  t.frame(1, () => {
    if (input.released("jump")) tickReleases += 1;
  });
  assertEquals(input.released("jump"), false, "only one edge");
  assertEquals(tickReleases, 1);
  // Space still drives nothing until it goes up and down again.
  t.frame(1, () => assertEquals(input.held("menuConfirm"), false));
  input.setButton("Space", false);
  input.setButton("Enter", true);
  t.frame(1, () => assert(input.pressed("menuConfirm")));
  // Enter on "Resume" pops the menu while Enter is still down.
  release();
  input.setButton("Space", true);
  let jumped = 0;
  for (let i = 0; i < 5; i++) {
    t.frame(1, () => {
      if (input.pressed("jump")) jumped += 1;
      assertEquals(input.pressed("menuConfirm"), false);
    });
  }
  assertEquals(jumped, 1, "the fresh Space press after the pop jumps exactly once");
});

Deno.test("contexts (I5): Tick views never see an edge that happened while Ticks were held", () => {
  const t = createTestInput();
  const { input } = t;
  input.setButton("Space", true);
  t.frame(1);
  const release = input.contexts.push("menu");
  // Frames without Ticks (a held simulation): menu navigation happens, Space goes up.
  input.setButton("Space", false);
  input.setButton("Enter", true);
  t.frame(0);
  assert(input.pressed("menuConfirm"));
  input.setButton("ArrowDown", true);
  t.frame(0);
  release();
  const seen: string[] = [];
  t.frame(1, () => {
    for (const action of ["jump", "menuConfirm", "menuDown"] as const) {
      if (input.pressed(action)) seen.push(`pressed ${action}`);
      if (input.released(action)) seen.push(`released ${action}`);
    }
  });
  assertEquals(seen, ["released jump"], "the jump release from the push, nothing from the menu");
  t.frame(1, () => assertEquals(input.held("jump"), false));
});
