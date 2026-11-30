/**
 * The Selection (M08 §6.2): set/add/toggle/clear with the last uid as primary, despawned uids
 * hidden and back after undo, click modes, and Prefab instance children selecting their root
 * unless Alt is held.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { applyClick, clickMode, createSelection, selectableUid } from "./selection.ts";

Deno.test("set, add and toggle keep the last uid as primary", () => {
  const selection = createSelection();
  selection.set(["a", "b"]);
  assertEquals(selection.primary.value, "b");
  selection.add(["a"]);
  assertEquals(selection.uids.value, ["b", "a"]);
  selection.toggle("a");
  assertEquals(selection.uids.value, ["b"]);
  selection.toggle("c");
  assertEquals(selection.primary.value, "c");
  selection.clear();
  assertEquals(selection.primary.value, null);
});

Deno.test("despawned uids drop out and return when they are alive again", () => {
  const alive = new Set(["a", "b"]);
  const selection = createSelection((uid) => alive.has(uid));
  selection.set(["a", "b", "ghost"]);
  assertEquals(selection.uids.value, ["a", "b"]);
  alive.delete("b");
  selection.refresh();
  assertEquals(selection.uids.value, ["a"]);
  alive.add("b");
  selection.refresh();
  assertEquals(selection.uids.value, ["a", "b"]);
});

Deno.test("clicks: plain replaces, Shift adds, Ctrl toggles, empty space clears", () => {
  const selection = createSelection();
  applyClick(selection, "a", clickMode({ shiftKey: false, ctrlKey: false }));
  applyClick(selection, "b", clickMode({ shiftKey: true, ctrlKey: false }));
  assertEquals(selection.uids.value, ["a", "b"]);
  applyClick(selection, "a", clickMode({ shiftKey: false, ctrlKey: true }));
  assertEquals(selection.uids.value, ["b"]);
  applyClick(selection, null, "add");
  assertEquals(selection.uids.value, ["b"]);
  applyClick(selection, null, "replace");
  assertEquals(selection.uids.value, []);
});

Deno.test("Prefab instance children select their root unless Alt is held; no uid selects nothing", () => {
  const child = { uid: { value: "crate-1/lid" }, prefabInstance: { path: "lid" } };
  assertEquals(selectableUid(child, false), "crate-1");
  assertEquals(selectableUid(child, true), "crate-1/lid");
  assertEquals(
    selectableUid({ uid: { value: "crate-1" }, prefabInstance: { path: "" } }, false),
    "crate-1",
  );
  assertEquals(selectableUid({}, false), null);
});
