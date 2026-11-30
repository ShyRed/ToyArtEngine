/**
 * The editor policy (M08 §3.1, §3.2, §20; EDT-14, PERF-09): which builds and Accounts may open the
 * editor, and the errors `open()` raises otherwise (TAE9002, TAE9601, TAE9611).
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { editorInBuildFromEnv } from "../build_flags.ts";
import {
  assertEditorMayOpen,
  type EditorBuildFlags,
  editorGate,
  hasEditorRole,
  resolveEditorPolicy,
} from "./editor_policy.ts";

const dev: EditorBuildFlags = { isDevBuild: true, devToolsAllowed: true, editorInBuild: true };
const automation: EditorBuildFlags = {
  isDevBuild: false,
  devToolsAllowed: true,
  editorInBuild: true,
};
const production: EditorBuildFlags = {
  isDevBuild: false,
  devToolsAllowed: false,
  editorInBuild: false,
};
const productionWithEditor: EditorBuildFlags = { ...production, editorInBuild: true };

/** The code `assertEditorMayOpen` throws, or null when it allows the open. */
function openError(
  policy: Parameters<typeof resolveEditorPolicy>[0],
  build: EditorBuildFlags,
  roles: readonly string[] | null = null,
): string | null {
  try {
    assertEditorMayOpen(editorGate(resolveEditorPolicy(policy), build), roles, "open()");
    return null;
  } catch (error) {
    assert(isToyArtError(error), String(error));
    return error.code;
  }
}

Deno.test("the option resolves to a policy: undefined and true are 'dev'", () => {
  assertEquals(resolveEditorPolicy(undefined), "dev");
  assertEquals(resolveEditorPolicy(true), "dev");
  assertEquals(resolveEditorPolicy("ship"), "ship");
  assertEquals(resolveEditorPolicy(false), false);
});

Deno.test("'dev' (the default): dev and automation builds only, no role check", () => {
  assertEquals(editorGate("dev", dev), { available: true, needsRole: false });
  assertEquals(editorGate("dev", automation), { available: true, needsRole: false });
  assertEquals(editorGate("dev", production), { available: false, blocked: "disabled" });
  assertEquals(editorGate("dev", productionWithEditor), { available: false, blocked: "disabled" });
  assertEquals(openError(undefined, dev), null);
  assertEquals(openError(undefined, production), "TAE9002");
});

Deno.test("false: never, in every build (TAE9002)", () => {
  for (const build of [dev, automation, production, productionWithEditor]) {
    assertEquals(editorGate(false, build).available, false);
    assertEquals(openError(false, build, ["editor"]), "TAE9002");
  }
});

Deno.test("'ship' in a production build: TAE9601 without the role, opens with editor or admin", () => {
  assertEquals(editorGate("ship", productionWithEditor), { available: true, needsRole: true });
  assertEquals(openError("ship", productionWithEditor), "TAE9601", "nobody signed in");
  assertEquals(openError("ship", productionWithEditor, ["player"]), "TAE9601");
  assertEquals(openError("ship", productionWithEditor, ["editor", "player"]), null);
  assertEquals(openError("ship", productionWithEditor, ["admin", "player"]), null);
  // An automation build is a production build too: the role is checked.
  assertEquals(openError("ship", automation, ["player"]), "TAE9601");
});

Deno.test("'ship' without the build opt-in: not available, TAE9611", () => {
  assertEquals(editorGate("ship", production), { available: false, blocked: "notInBuild" });
  assertEquals(openError("ship", production, ["admin"]), "TAE9611");
});

Deno.test("'ship' in a dev build needs no role", () => {
  assertEquals(editorGate("ship", dev), { available: true, needsRole: false });
  assertEquals(openError("ship", dev), null);
});

Deno.test("hasEditorRole: editor or admin", () => {
  assertEquals(hasEditorRole(null), false);
  assertEquals(hasEditorRole(["player"]), false);
  assertEquals(hasEditorRole(["editor"]), true);
  assertEquals(hasEditorRole(["admin"]), true);
});

Deno.test("editorInBuild from Vite's env: dev, automation or VITE_TOYART_EDITOR=true", () => {
  assertEquals(editorInBuildFromEnv(undefined), true, "outside Vite counts as a dev build");
  assertEquals(editorInBuildFromEnv({ DEV: true }), true);
  assertEquals(editorInBuildFromEnv({ DEV: false }), false);
  assertEquals(editorInBuildFromEnv({ DEV: false, VITE_TOYART_AUTOMATION: "true" }), true);
  assertEquals(editorInBuildFromEnv({ DEV: false, VITE_TOYART_EDITOR: "true" }), true);
  assertEquals(editorInBuildFromEnv({ DEV: false, VITE_TOYART_EDITOR: "1" }), false);
});

Deno.test("the errors carry their codes and the method", () => {
  const error = assertThrows(() =>
    assertEditorMayOpen({ available: false, blocked: "notInBuild" }, null, "game.editor.open()")
  );
  assert(isToyArtError(error, "TAE9611"));
  assert(error.message.includes("game.editor.open()"));
});
