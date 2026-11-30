/**
 * Apply and revert overrides are reachable from the palette (M08 §11): the commands act on the
 * Prefab instance the selection belongs to, Apply asks for confirmation first, and both say so
 * when nothing suitable is selected.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { definePlugin } from "@toyart/core";
import { PrefabInstance } from "@toyart/world";
import { CONTENT_COMMANDS } from "../content_panels.ts";
import { contentStateOf } from "../save/content_state.ts";
import { fakeHost, fakeSession } from "../save/fake_tools.ts";
import type { ContentContext } from "../save/seams.ts";
import { testWorld } from "../save/test_world.ts";
import { selectedInstance } from "./prefab_actions.tsx";

const plugin = definePlugin({ name: "overrideCommandsTest", components: [PrefabInstance] });

/** A context whose World holds one instance of prefab.crate (with a child) and a plain Entity. */
function context(): ContentContext {
  const world = testWorld([plugin]);
  world.spawn({
    uid: { value: "crate-1" },
    transform: {},
    prefabInstance: { prefab: "prefab.crate", path: "" },
  });
  world.spawn({
    uid: { value: "crate-1/lid" },
    transform: {},
    prefabInstance: { prefab: "prefab.crate", path: "lid" },
  });
  world.spawn({ uid: { value: "floor" }, transform: {} });
  world.flush();
  return { host: fakeHost(world), session: fakeSession(world, null) };
}

const command = (id: string) => CONTENT_COMMANDS.find((candidate) => candidate.id === id)!;

Deno.test({
  name: "apply and revert overrides are palette commands on the selected instance",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const ctx = context();
    const state = contentStateOf(ctx);
    assertEquals(command("editor.revertOverrides").title.includes("Revert"), true);

    ctx.session.selection.set(["floor"]);
    assertEquals(selectedInstance(ctx), null);
    await command("editor.applyOverrides").run(ctx);
    assertEquals(state.dialog.value, null, "no confirmation without an instance");
    assertEquals(
      state.save.toasts.value.at(-1),
      "Select a Prefab instance to apply its overrides.",
    );
    await command("editor.revertOverrides").run(ctx);
    assertEquals(
      state.save.toasts.value.at(-1),
      "Select a Prefab instance to revert its overrides.",
    );

    ctx.session.selection.set(["crate-1/lid"]);
    assertEquals(selectedInstance(ctx), "crate-1", "a child selects its instance");
    await command("editor.applyOverrides").run(ctx);
    assertEquals(state.dialog.value, "applyOverrides", "Apply asks for confirmation first");
  },
});
