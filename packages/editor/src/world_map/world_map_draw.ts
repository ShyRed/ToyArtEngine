/**
 * Draws the World Map (EDT-21, M13 contract §16.2) into a 2D canvas context: Chunks coloured by
 * state with stalled and failed marks and their Edit Layer op counts, the server's Chunks outside
 * the client's rings, the selection, the Streaming Ring outlines and the Player marker. Only the
 * context members in {@link MapCanvas} are used, so tests draw into a recording fake.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { StreamingRingRadii } from "@toyart/world";
import type { EditorChunkInfo } from "../open_world_seam.ts";
import {
  CHUNK_PROBLEM_COLOR,
  CHUNK_STATE_COLORS,
  chunkId,
  chunkRect,
  onMap,
  ringRect,
  SELECTED_CHUNK_COLOR,
  SERVER_CHUNK_COLOR,
  type WorldMapView,
  worldPoint,
} from "./world_map_model.ts";
import type { ServerChunkStatus } from "./world_map_server.ts";

/** The CanvasRenderingContext2D members the map uses. */
export interface MapCanvas {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  clearRect(x: number, y: number, width: number, height: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  strokeRect(x: number, y: number, width: number, height: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, radius: number, start: number, end: number): void;
  fill(): void;
  stroke(): void;
  fillText(text: string, x: number, y: number): void;
}

/** What one frame of the map shows. */
export interface WorldMapScene {
  readonly view: WorldMapView;
  readonly chunks: readonly EditorChunkInfo[];
  readonly rings: StreamingRingRadii;
  readonly player: Readonly<Vec3> | null;
  /** The server's Chunks (Project editors), or empty. */
  readonly server: readonly ServerChunkStatus[];
  /** Selected Chunk ids ("x,z"). */
  readonly selected: readonly string[];
}

/** TUNED: the smallest Chunk square (px) that gets its op count written in it. */
export const MAP_LABEL_MIN_CELL_PX = 14;

/** Background of the map. */
const BACKGROUND = "#15181E";

/** Draws `scene` into `canvas`. */
export function drawWorldMap(canvas: MapCanvas, scene: WorldMapScene): void {
  const { view } = scene;
  canvas.clearRect(0, 0, view.width, view.height);
  canvas.fillStyle = BACKGROUND;
  canvas.fillRect(0, 0, view.width, view.height);
  const known = new Set<string>();
  for (const chunk of scene.chunks) {
    if (!onMap(view, chunk.key)) continue;
    known.add(chunkId(chunk.key));
    drawChunk(canvas, view, chunk);
  }
  drawServerChunks(canvas, view, scene.server, known);
  drawSelection(canvas, view, scene.selected);
  drawRings(canvas, view, scene.rings);
  if (scene.player !== null) drawPlayer(canvas, view, scene.player);
}

/** One client Chunk: its state's fill, the stalled and failed marks, the op count. */
function drawChunk(canvas: MapCanvas, view: WorldMapView, chunk: EditorChunkInfo): void {
  const rect = chunkRect(view, chunk.key);
  canvas.fillStyle = CHUNK_STATE_COLORS[chunk.state];
  canvas.fillRect(rect.x + 0.5, rect.y + 0.5, rect.size - 1, rect.size - 1);
  if (chunk.stalled) {
    canvas.strokeStyle = CHUNK_PROBLEM_COLOR;
    canvas.lineWidth = 2;
    canvas.strokeRect(rect.x + 1, rect.y + 1, rect.size - 2, rect.size - 2);
  }
  if (chunk.failed) {
    canvas.strokeStyle = CHUNK_PROBLEM_COLOR;
    canvas.lineWidth = 2;
    canvas.beginPath();
    canvas.moveTo(rect.x + 2, rect.y + 2);
    canvas.lineTo(rect.x + rect.size - 2, rect.y + rect.size - 2);
    canvas.moveTo(rect.x + rect.size - 2, rect.y + 2);
    canvas.lineTo(rect.x + 2, rect.y + rect.size - 2);
    canvas.stroke();
  }
  if (chunk.editOps > 0 && rect.size >= MAP_LABEL_MIN_CELL_PX) {
    canvas.fillStyle = "#FFFFFF";
    canvas.font = "12px system-ui, sans-serif";
    canvas.textAlign = "center";
    canvas.textBaseline = "middle";
    canvas.fillText(String(chunk.editOps), rect.x + rect.size / 2, rect.y + rect.size / 2);
  }
}

/** Server Chunks the client does not stream: outlined. */
function drawServerChunks(
  canvas: MapCanvas,
  view: WorldMapView,
  server: readonly ServerChunkStatus[],
  known: ReadonlySet<string>,
): void {
  canvas.strokeStyle = SERVER_CHUNK_COLOR;
  canvas.lineWidth = 1;
  for (const chunk of server) {
    if (known.has(chunkId(chunk.key)) || !onMap(view, chunk.key)) continue;
    const rect = chunkRect(view, chunk.key);
    canvas.strokeRect(rect.x + 1, rect.y + 1, rect.size - 2, rect.size - 2);
  }
}

/** Selected Chunks: a thick accent outline. */
function drawSelection(canvas: MapCanvas, view: WorldMapView, selected: readonly string[]): void {
  canvas.strokeStyle = SELECTED_CHUNK_COLOR;
  canvas.lineWidth = 2;
  for (const id of selected) {
    const [x, z] = id.split(",").map(Number);
    if (!onMap(view, { x, z })) continue;
    const rect = chunkRect(view, { x, z });
    canvas.strokeRect(rect.x, rect.y, rect.size, rect.size);
  }
}

/** The three Streaming Rings around the centre. */
function drawRings(canvas: MapCanvas, view: WorldMapView, rings: StreamingRingRadii): void {
  canvas.lineWidth = 1;
  for (
    const [radius, color] of [
      [rings.lowDetail, CHUNK_STATE_COLORS.lowDetail],
      [rings.render, CHUNK_STATE_COLORS.render],
      [rings.simulate, CHUNK_STATE_COLORS.simulate],
    ] as const
  ) {
    const rect = ringRect(view, radius);
    canvas.strokeStyle = color;
    canvas.strokeRect(rect.x, rect.y, rect.size, rect.size);
  }
}

/** The Player: a white dot with a dark rim. */
function drawPlayer(canvas: MapCanvas, view: WorldMapView, player: Readonly<Vec3>): void {
  const point = worldPoint(view, player);
  canvas.beginPath();
  canvas.arc(point.x, point.y, 4, 0, Math.PI * 2);
  canvas.fillStyle = "#FFFFFF";
  canvas.fill();
  canvas.strokeStyle = BACKGROUND;
  canvas.lineWidth = 1.5;
  canvas.stroke();
}
