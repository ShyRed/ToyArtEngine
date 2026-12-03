/**
 * Drawing the World Map (M13 §16.2) into a recording canvas: Chunks filled by state, stalled
 * Chunks outlined and failed ones crossed in the problem colour, op counts written, server-only
 * Chunks outlined, the selection, three ring outlines and the Player marker; and the panel shows
 * TAE9614's text outside an Open World.
 */

import { assert, assertEquals } from "@std/assert";
import type { VNode } from "preact";
import { DEFAULT_STREAMING_RINGS } from "@toyart/world";
import type { EditorContext } from "../extensions/define_extension.ts";
import { fakeOpenWorldSeam } from "../open_world_test_support.ts";
import { drawWorldMap, type MapCanvas } from "./world_map_draw.ts";
import {
  CHUNK_PROBLEM_COLOR,
  CHUNK_STATE_COLORS,
  SELECTED_CHUNK_COLOR,
  SERVER_CHUNK_COLOR,
} from "./world_map_model.ts";
import { WorldMapBody, worldMapUnavailableText } from "./world_map_panel.tsx";

/** A canvas that records every call with the style in effect. */
function recordingCanvas(): MapCanvas & { readonly calls: string[] } {
  const calls: string[] = [];
  const canvas = {
    calls,
    fillStyle: "" as MapCanvas["fillStyle"],
    strokeStyle: "" as MapCanvas["strokeStyle"],
    lineWidth: 1,
    font: "",
    textAlign: "start" as CanvasTextAlign,
    textBaseline: "alphabetic" as CanvasTextBaseline,
    clearRect: () => calls.push("clear"),
    fillRect: (x: number, y: number, w: number, h: number) =>
      calls.push(`fillRect ${canvas.fillStyle} ${x},${y},${w},${h}`),
    strokeRect: (x: number, y: number, w: number, h: number) =>
      calls.push(`strokeRect ${canvas.strokeStyle} ${x},${y},${w},${h}`),
    beginPath: () => calls.push("beginPath"),
    moveTo: () => {},
    lineTo: () => {},
    arc: (x: number, y: number) => calls.push(`arc ${x},${y}`),
    fill: () => calls.push(`fill ${canvas.fillStyle}`),
    stroke: () => calls.push(`stroke ${canvas.strokeStyle}`),
    fillText: (text: string, x: number, y: number) => calls.push(`text ${text} ${x},${y}`),
  };
  return canvas;
}

Deno.test("the map draws states, marks, op counts, server Chunks, selection, rings, Player", () => {
  const canvas = recordingCanvas();
  drawWorldMap(canvas, {
    view: { center: { x: 0, z: 0 }, zoom: 16, width: 330, height: 330 },
    chunks: [
      { key: { x: 0, z: 0 }, state: "simulate", stalled: true, failed: false, editOps: 7 },
      { key: { x: 1, z: 0 }, state: "render", stalled: false, failed: true, editOps: 0 },
      { key: { x: 40, z: 0 }, state: "lowDetail", stalled: false, failed: false, editOps: 0 },
    ],
    rings: DEFAULT_STREAMING_RINGS,
    player: { x: 32, y: 0, z: 32 },
    server: [
      {
        key: { x: 0, z: 0 },
        state: "active",
        revision: 1,
        lastEditSeq: 7,
        compactedThrough: 0,
        editOps: 7,
        generatorVersions: {},
      },
      {
        key: { x: -5, z: 2 },
        state: "evicted",
        revision: 1,
        lastEditSeq: 2,
        compactedThrough: 0,
        editOps: 2,
        generatorVersions: {},
      },
    ],
    selected: ["-5,2"],
  });
  const calls = canvas.calls;
  assert(calls.includes(`fillRect ${CHUNK_STATE_COLORS.simulate} 160.5,160.5,9,9`));
  assert(calls.includes(`strokeRect ${CHUNK_PROBLEM_COLOR} 161,161,8,8`)); // stalled
  assert(calls.includes(`fillRect ${CHUNK_STATE_COLORS.render} 170.5,160.5,9,9`));
  assert(calls.includes(`stroke ${CHUNK_PROBLEM_COLOR}`)); // failed: crossed
  assert(
    !calls.some((call) =>
      call.includes(CHUNK_STATE_COLORS.lowDetail + " ") && call.startsWith("fillRect")
    ),
    "off-map Chunk drawn",
  );
  assertEquals(calls.filter((call) => call.startsWith(`strokeRect ${SERVER_CHUNK_COLOR}`)), [
    `strokeRect ${SERVER_CHUNK_COLOR} 111,181,8,8`,
  ]);
  assert(calls.includes(`strokeRect ${SELECTED_CHUNK_COLOR} 110,180,10,10`));
  assert(calls.includes(`strokeRect ${CHUNK_STATE_COLORS.simulate} 150,150,30,30`)); // ring 1
  assert(calls.includes(`strokeRect ${CHUNK_STATE_COLORS.render} 130,130,70,70`)); // ring 3
  assert(calls.includes(`strokeRect ${CHUNK_STATE_COLORS.lowDetail} 100,100,130,130`)); // ring 6
  assertEquals(calls.filter((call) => call.startsWith("text")), []); // 10 px squares: no labels
  assert(calls.includes("arc 165,165"));
});

Deno.test("op counts are written in large enough squares", () => {
  const canvas = recordingCanvas();
  drawWorldMap(canvas, {
    view: { center: { x: 0, z: 0 }, zoom: 16, width: 660, height: 660 },
    chunks: [{ key: { x: 0, z: 0 }, state: "render", stalled: false, failed: false, editOps: 12 }],
    rings: DEFAULT_STREAMING_RINGS,
    player: null,
    server: [],
    selected: [],
  });
  assertEquals(canvas.calls.filter((call) => call.startsWith("text")), ["text 12 330,330"]);
});

Deno.test("outside an Open World the panel shows TAE9614", () => {
  const text = worldMapUnavailableText();
  assert(text.startsWith("TAE9614"), text);
  for (const openWorld of [undefined, fakeOpenWorldSeam({ active: false })]) {
    const context = { host: { openWorld }, session: {} } as unknown as EditorContext;
    const view = WorldMapBody({ context }) as VNode<{ children: VNode<{ children: unknown }> }>;
    assertEquals(view.props.children.props.children, text);
  }
});
