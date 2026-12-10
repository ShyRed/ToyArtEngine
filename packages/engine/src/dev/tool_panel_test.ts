/**
 * M22 §12.3: an engine tool panel lives in one host at a time. Mounting it in a second host
 * disposes the first mount and tells the listeners which element lost it; a stale disposer does
 * nothing; the set's dispose ends every mount.
 */

import { assertEquals, assertThrows } from "@std/assert";
import { createToolPanelSet, type ToolPanelDefinition, type ToolPanelName } from "./tool_panel.ts";

/** A definition that records renders and cleanups per element id. */
function definition(name: ToolPanelName, log: string[]): ToolPanelDefinition {
  return {
    name,
    title: () => `title:${name}`,
    icon: "bug",
    hotkey: "F2",
    render(element) {
      const id = (element as unknown as { id: string }).id;
      log.push(`render ${name} in ${id}`);
      return () => log.push(`cleanup ${name} in ${id}`);
    },
  };
}

const element = (id: string) => ({ id }) as unknown as HTMLElement;

Deno.test("a tool panel is mounted in at most one host", () => {
  const log: string[] = [];
  const set = createToolPanelSet([definition("devTools", log), definition("console", log)]);
  const evicted: string[] = [];
  set.onEvicted((name, from) =>
    evicted.push(`${name} from ${(from as unknown as { id: string }).id}`)
  );
  const dock = element("dock");
  const editor = element("editor");

  const first = set.get("devTools").mount(dock);
  assertEquals(set.mountedIn("devTools"), dock);
  const second = set.get("devTools").mount(editor);
  assertEquals(log, [
    "render devTools in dock",
    "cleanup devTools in dock",
    "render devTools in editor",
  ]);
  assertEquals(evicted, ["devTools from dock"]);
  assertEquals(set.mountedIn("devTools"), editor);

  first.dispose(); // the dock's stale handle
  assertEquals(set.mountedIn("devTools"), editor, "a stale disposer leaves the new mount alone");
  second.dispose();
  assertEquals(set.mountedIn("devTools"), null);

  set.get("console").mount(dock);
  set.dispose();
  assertEquals(log.at(-1), "cleanup console in dock");
  assertEquals(set.panels.map((panel) => [panel.name, panel.title, panel.hotkey]), [
    ["devTools", "title:devTools", "F2"],
    ["console", "title:console", "F2"],
  ]);
  assertThrows(() => set.get("network"));
});
