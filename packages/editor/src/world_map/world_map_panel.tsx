/** @jsxImportSource preact */
/**
 * The "World Map" panel (EDT-21, M13 contract §16.2, bottom dock): a canvas of the Chunks around
 * the ring centre (zoom ±16 to ±64 Chunks) coloured by state, with stalled and failed marks, Edit
 * Layer op counts, the Player marker, ring outlines and a legend. A click teleports to the Chunk's
 * centre at terrain height + 2 m. Project editors also see the server's Chunk list, select Chunks
 * (Shift+click on the map, or the list's checkboxes) and upgrade them to the Recipe's current
 * Generator Versions. Outside an Open World the panel shows TAE9614's text.
 *
 * @module
 */

import type { VNode } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { DEFAULT_STREAMING_RINGS } from "@toyart/world";
import { editorErrors } from "../editor_errors.ts";
import type { EditorContext, EditorPanel } from "../extensions/define_extension.ts";
import type { EditorOpenWorldSeam } from "../open_world_seam.ts";
import { drawWorldMap, type MapCanvas } from "./world_map_draw.ts";
import {
  CHUNK_PROBLEM_COLOR,
  CHUNK_STATE_COLORS,
  chunkAtPoint,
  chunkId,
  SERVER_CHUNK_COLOR,
  stepZoom,
  type WorldMapView,
} from "./world_map_model.ts";
import { type WorldMapHttp, worldMapHttp } from "./world_map_server.ts";
import {
  refreshServerChunks,
  teleportToChunk,
  toggleSelected,
  upgradeSelected,
  upgradeSummary,
  type WorldMapState,
  worldMapState,
} from "./world_map_state.ts";

/** Canvas edge, CSS px. */
export const WORLD_MAP_CANVAS_PX = 320;

/** TUNED: server Chunks listed in the panel (the map draws all of them). */
const SERVER_LIST_LIMIT = 200;

/** TAE9614's text (the panel outside an Open World). */
export function worldMapUnavailableText(): string {
  return editorErrors.worldMapNeedsOpenWorld({}).message.split("\n", 1)[0];
}

/** The legend entries: label and colour. */
export const WORLD_MAP_LEGEND: readonly { readonly label: string; readonly color: string }[] = [
  { label: "Simulate", color: CHUNK_STATE_COLORS.simulate },
  { label: "Render", color: CHUNK_STATE_COLORS.render },
  { label: "Low detail", color: CHUNK_STATE_COLORS.lowDetail },
  { label: "Unloaded", color: CHUNK_STATE_COLORS.unloaded },
  { label: "Stalled / failed", color: CHUNK_PROBLEM_COLOR },
  { label: "Server only", color: SERVER_CHUNK_COLOR },
];

/** The map's view for the seam's current centre. */
function currentView(seam: EditorOpenWorldSeam, state: WorldMapState): WorldMapView {
  return {
    center: seam.center(),
    zoom: state.zoom.value,
    width: WORLD_MAP_CANVAS_PX,
    height: WORLD_MAP_CANVAS_PX,
  };
}

/** The canvas: drawn after every render; redrawn when the seam reports a change. */
function MapCanvasView(
  props: {
    readonly seam: EditorOpenWorldSeam;
    readonly state: WorldMapState;
    readonly http: WorldMapHttp | null;
  },
): VNode {
  const { seam, state, http } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => seam.onChange(() => state.version.value++), [seam, state]);
  void state.version.value; // re-render (and redraw) on Chunk changes
  const view = currentView(seam, state);
  const server = state.server.value;
  const selected = state.selected.value;
  useEffect(() => {
    const context = canvas.current?.getContext("2d") as MapCanvas | null | undefined;
    if (context == null) return;
    drawWorldMap(context, {
      view,
      chunks: seam.chunks(),
      rings: seam.rings ?? DEFAULT_STREAMING_RINGS,
      player: seam.playerPosition?.() ?? null,
      server: server.status === "ready" ? server.chunks : [],
      selected,
    });
  });
  const click = (event: MouseEvent) => {
    const bounds = (event.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    const key = chunkAtPoint(view, event.clientX - bounds.left, event.clientY - bounds.top);
    if (event.shiftKey && http !== null) toggleSelected(state, key);
    else teleportToChunk(state, seam, key);
  };
  return (
    <canvas
      ref={canvas}
      width={WORLD_MAP_CANVAS_PX}
      height={WORLD_MAP_CANVAS_PX}
      aria-label="World Map: click a Chunk to teleport there"
      data-editor-world-map={`${view.center.x},${view.center.z}`}
      onClick={click}
    />
  );
}

/** The server's Chunk list with selection and the Upgrade button (Project editors). */
function ServerChunks(
  props: {
    readonly state: WorldMapState;
    readonly http: WorldMapHttp;
    readonly worldId: string;
  },
): VNode {
  const { state, http, worldId } = props;
  const server = state.server.value;
  const selected = state.selected.value;
  const upgrade = state.upgrade.value;
  useEffect(() => {
    if (state.server.peek().status === "idle") void refreshServerChunks(state, http, worldId);
  }, [state, http, worldId]);
  const summary = upgradeSummary(upgrade);
  return (
    <section aria-label="Server Chunks">
      <p>
        <button type="button" onClick={() => void refreshServerChunks(state, http, worldId)}>
          Refresh
        </button>{" "}
        <button
          type="button"
          data-editor-action="editor.upgradeChunks"
          disabled={selected.length === 0 || upgrade.status === "running"}
          onClick={() => void upgradeSelected(state, http, worldId)}
        >
          Upgrade {selected.length} selected
        </button>
      </p>
      {summary === null
        ? null
        : <p role="status" data-editor-upgrade={upgrade.status}>{summary}</p>}
      {upgrade.status === "done" && upgrade.result.errors.length > 0
        ? <ul>{upgrade.result.errors.map((error, index) => <li key={index}>{error}</li>)}</ul>
        : null}
      {server.status === "loading" ? <p>Loading the server's Chunks…</p> : null}
      {server.status === "failed" ? <p role="status">{server.message}</p> : null}
      {server.status === "ready"
        ? (
          <ul class="toyart-editor-list" aria-label="Server Chunks">
            {server.chunks.slice(0, SERVER_LIST_LIMIT).map((chunk) => {
              const id = chunkId(chunk.key);
              const versions = Object.entries(chunk.generatorVersions)
                .map(([step, version]) => `${step}@${version}`).join(", ");
              return (
                <li key={id}>
                  <label>
                    <input
                      type="checkbox"
                      data-editor-server-chunk={id}
                      checked={selected.includes(id)}
                      onChange={() => toggleSelected(state, chunk.key)}
                    />
                    {id} {chunk.state}, rev {chunk.revision}, {chunk.editOps} ops
                    {versions === "" ? "" : `, ${versions}`}
                  </label>
                </li>
              );
            })}
          </ul>
        )
        : null}
    </section>
  );
}

/** The panel body. */
export function WorldMapBody({ context }: { readonly context: EditorContext }): VNode {
  const seam = context.host.openWorld;
  if (seam === undefined || !seam.active) {
    return (
      <section aria-label="World Map">
        <p role="status" data-editor-code="TAE9614">{worldMapUnavailableText()}</p>
      </section>
    );
  }
  const state = worldMapState(context.session);
  const http = seam.worldId === "" ? null : worldMapHttp(context.host);
  const teleportError = state.teleportError.value;
  return (
    <section aria-label="World Map">
      <p>
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => state.zoom.value = stepZoom(state.zoom.peek(), -1)}
        >
          +
        </button>
        <output data-editor-world-map-zoom={state.zoom.value}>±{state.zoom.value} Chunks</output>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => state.zoom.value = stepZoom(state.zoom.peek(), 1)}
        >
          −
        </button>
      </p>
      <MapCanvasView seam={seam} state={state} http={http} />
      {teleportError === null ? null : <p role="status">{teleportError}</p>}
      <ul aria-label="Legend">
        {WORLD_MAP_LEGEND.map((entry) => (
          <li key={entry.label}>
            <span style={{ color: entry.color }}>■</span> {entry.label}
          </li>
        ))}
      </ul>
      {http === null ? null : <ServerChunks state={state} http={http} worldId={seam.worldId} />}
    </section>
  );
}

/** The "World Map" panel. */
export const WORLD_MAP_PANEL: EditorPanel = {
  name: "worldMap",
  title: "World Map",
  dock: "bottom",
  render: (context) => <WorldMapBody context={context} />,
};
