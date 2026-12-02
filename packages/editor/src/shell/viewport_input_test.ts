/**
 * Viewport input around a tool stroke (M11 §13.1): a Kit brush stroke captures the pointer and is
 * one closed undo step however it ends (pointerup, pointercancel, lost capture, Esc or leaving
 * Edit Mode), so the next stroke is a separate step.
 */

import { signal } from "@preact/signals";
import { assertEquals } from "@std/assert";
import type { HeadlessGame } from "@toyart/engine";
import { headlessGame, testHost } from "../editor_test_support.ts";
import { kitBrushState } from "../kit_brush/kit_brush_state.ts";
import { createEditorSession } from "../session/editor_session.ts";
import { type SessionInternals, sessionInternals } from "../session/editor_state.ts";
import { installViewportInput, type ViewportInput } from "./viewport_input.ts";

/** Pixels per meter of the fake top-down view: canvas (x, y) looks straight down at (x/10, y/10). */
const PX_PER_M = 10;

/** A fake canvas at the page origin that records pointer captures. */
class FakeCanvas extends EventTarget {
  readonly captured: number[] = [];
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 800, height: 600 };
  }
  setPointerCapture(pointerId: number) {
    this.captured.push(pointerId);
  }
}

/** A Kit brush session in Edit Mode (a writable mode signal) on a straight-down renderer. */
function brushRig(game: HeadlessGame) {
  const renderer = {
    backend: "none",
    canvas: null,
    screenRay(
      x: number,
      y: number,
      out: { origin: { x: number; y: number; z: number }; direction: typeof out.origin },
    ) {
      Object.assign(out.origin, { x: x / PX_PER_M, y: 50, z: y / PX_PER_M });
      Object.assign(out.direction, { x: 0, y: -1, z: 0 });
      return true;
    },
  };
  const session = createEditorSession(testHost(game, { renderer: renderer as never }));
  const real = sessionInternals(session);
  const mode = signal<"edit" | "testRun">("edit");
  const internals: SessionInternals = {
    ...real,
    session: Object.assign(Object.create(session), { mode }),
  };
  kitBrushState(session).kit.value = "kit.stone-path";
  real.ui.extensionTool.value = "kitBrush";
  const canvas = new FakeCanvas();
  const input = installViewportInput(internals, canvas as unknown as HTMLElement);
  return { session, mode, canvas, input };
}

/** Dispatches a pointer event of `type` at cell (x, z) of a 1 m grid. */
function pointer(canvas: EventTarget, type: string, x: number, z: number, buttons = 1): void {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, {
    pointerId: 7,
    button: 0,
    buttons,
    clientX: x * PX_PER_M,
    clientY: z * PX_PER_M,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
  });
  canvas.dispatchEvent(event);
}

/** Paints a stroke from cell (0, row) to (3, row) and ends it with `end`. */
function strokeEndedBy(
  rig: ReturnType<typeof brushRig>,
  row: number,
  end: (rig: ReturnType<typeof brushRig>) => void,
): void {
  pointer(rig.canvas, "pointerdown", 0, row);
  pointer(rig.canvas, "pointermove", 3, row);
  end(rig);
}

/** Asserts two strokes became two separate undo steps, undone one at a time. */
function assertTwoSteps(rig: ReturnType<typeof brushRig>): void {
  assertEquals(rig.session.commands.history(), ["Paint Kit Pieces", "Paint Kit Pieces"]);
  rig.session.commands.undo();
  assertEquals(rig.session.commands.history(), ["Paint Kit Pieces"]);
  rig.session.commands.undo();
  assertEquals(rig.session.commands.history(), []);
}

const ENDINGS: Record<string, (rig: ReturnType<typeof brushRig>) => void> = {
  "lost pointer capture": (rig) => pointer(rig.canvas, "lostpointercapture", 3, 0, 0),
  "pointercancel": (rig) => pointer(rig.canvas, "pointercancel", 3, 0, 0),
  "Esc (cancelDrag)": (rig) => assertEquals(rig.input.cancelDrag(), true),
  "leaving Edit Mode": (rig) => {
    rig.mode.value = "testRun";
    rig.mode.value = "edit";
  },
};

for (const [name, end] of Object.entries(ENDINGS)) {
  Deno.test(`a Kit brush stroke ended by ${name} is one closed undo step`, async () => {
    const game = await headlessGame();
    let input: ViewportInput | null = null;
    try {
      const rig = brushRig(game);
      input = rig.input;
      strokeEndedBy(rig, 0, end);
      assertEquals(rig.canvas.captured, [7], "the stroke captures the pointer");
      assertEquals(rig.session.commands.history(), ["Paint Kit Pieces"]);
      assertEquals(rig.session.testHooks.kitBrush().lastCells.length, 4);
      strokeEndedBy(rig, 2, (r) => pointer(r.canvas, "pointerup", 3, 2, 0));
      assertTwoSteps(rig);
    } finally {
      input?.dispose();
      game.stop();
    }
  });
}

Deno.test("a stroke still ends on pointerup after the tool was switched mid-stroke", async () => {
  const game = await headlessGame();
  let input: ViewportInput | null = null;
  try {
    const rig = brushRig(game);
    input = rig.input;
    strokeEndedBy(rig, 0, (r) => {
      sessionInternals(r.session).ui.extensionTool.value = null;
      pointer(r.canvas, "pointerup", 3, 0, 0);
      sessionInternals(r.session).ui.extensionTool.value = "kitBrush";
    });
    strokeEndedBy(rig, 2, (r) => pointer(r.canvas, "pointerup", 3, 2, 0));
    assertTwoSteps(rig);
  } finally {
    input?.dispose();
    game.stop();
  }
});
