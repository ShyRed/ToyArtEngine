/**
 * The music box panel (M15 §12.1): an HTML panel in the `left` Overlay Slot with an intensity
 * slider, a style select, a procedural / stems switch, section buttons, a MIDI select, a file input
 * that plays a local `.mid` and a live readout of bar, beat, section and active layers. Sandbox
 * code only, loaded on demand by Plugin "sandboxMusicBox" (KeyM), so it adds nothing to the eager
 * bundle. Elements carry `data-music-box-*` attributes for tests.
 *
 * @module
 */

import type { UiElement, UiRuntime, World } from "@toyart/engine";
import type {} from "./music_box.ts"; // the musicBox Resource type
import {
  MUSIC_BOX_MIDI,
  MUSIC_BOX_STYLES,
  MusicBoxControls,
  type MusicBoxMode,
  type MusicBoxMusic,
} from "./music_box_controls.ts";

const PANEL_CSS = `
[data-music-box-panel] { pointer-events: auto; display: grid; gap: 6px; width: 250px;
  margin: 8px; padding: 8px 10px; border-radius: 10px; background: #fff4dee6; color: #3b3552;
  font: 12px system-ui, sans-serif; }
[data-music-box-panel] .music-box-row { display: flex; align-items: center; gap: 6px;
  flex-wrap: wrap; }
[data-music-box-panel] input[type=range] { flex: 1 1 100px; min-width: 0; }
[data-music-box-panel] button, [data-music-box-panel] select { font: inherit; padding: 2px 8px;
  border-radius: 8px; border: 1px solid #b8a99a; background: #f6ebd9; color: inherit; }
[data-music-box-panel] button[aria-pressed=true] { background: #e8c98f; }
[data-music-box-readout] { font-variant-numeric: tabular-nums; }
`;

/** How often the readout is refreshed while the panel is shown, ms. */
const READOUT_REFRESH_MS = 100;

/** A mounted panel. */
export interface MusicBoxPanel {
  /** Rewrites the readout when its text changed. */
  update(): void;
  /** Removes the panel and its style. */
  dispose(): void;
}

/** The mounted panel of each Game. */
const mounted = new WeakMap<
  World,
  { panel: MusicBoxPanel; timer: ReturnType<typeof setInterval> }
>();

/**
 * Shows or removes the panel to match `musicBox.panelOpen` (Plugin "sandboxMusicBox" calls it
 * after KeyM); while shown, the readout refreshes every {@link READOUT_REFRESH_MS}.
 */
export function showMusicBoxPanel(world: World): void {
  const open = world.resource("musicBox").panelOpen;
  const current = mounted.get(world);
  if (!open && current !== undefined) {
    clearInterval(current.timer);
    current.panel.dispose();
    mounted.delete(world);
  } else if (open && current === undefined) {
    const panel = mountMusicBoxPanel(world.resource("ui"), world.resource("audio").music);
    if (panel === null) return;
    mounted.set(world, { panel, timer: setInterval(() => panel.update(), READOUT_REFRESH_MS) });
  }
}

/** Creates an element with optional text. */
function element(document: Document, tag: string, text?: string): HTMLElement {
  const created = document.createElement(tag);
  if (text !== undefined) created.textContent = text;
  return created;
}

/** A labelled row. */
function row(document: Document, label: string, ...children: HTMLElement[]): HTMLElement {
  const line = element(document, "div");
  line.className = "music-box-row";
  line.append(element(document, "span", label), ...children);
  return line;
}

/** A select with one option per value (plus an optional empty first option). */
function select(document: Document, values: readonly string[], empty?: string): HTMLSelectElement {
  const list = document.createElement("select");
  if (empty !== undefined) list.append(new Option(empty, ""));
  for (const value of values) list.append(new Option(value, value));
  return list;
}

/** Mounts the panel in `ui`'s `left` Overlay Slot; null when the Game has no document. */
export function mountMusicBoxPanel(ui: UiRuntime, music: MusicBoxMusic): MusicBoxPanel | null {
  if (ui.document === null) return null;
  const document = ui.document as unknown as Document;
  const controls = new MusicBoxControls(music);
  const style = element(document, "style", PANEL_CSS);
  document.head.append(style);
  const panel = element(document, "section");
  panel.setAttribute("data-music-box-panel", "");
  panel.setAttribute("aria-label", "Music box");

  const slider = document.createElement("input");
  Object.assign(slider, { type: "range", min: "0", max: "1", step: "0.05" });
  slider.value = String(music.intensity);
  slider.setAttribute("data-music-box-intensity", "");
  slider.setAttribute("aria-label", "Intensity");
  slider.addEventListener("input", () => controls.setIntensity(Number(slider.value)));

  const styles = select(document, MUSIC_BOX_STYLES);
  styles.setAttribute("data-music-box-style", "");
  styles.addEventListener("change", () => controls.setStyle(styles.value));

  const sectionRow = row(document, "Section");
  const modeButtons = (["procedural", "stems"] as const).map((mode) => {
    const button = element(document, "button", mode);
    button.setAttribute("data-music-box-mode", mode);
    button.addEventListener("click", () => {
      controls.setMode(mode);
      showMode(mode);
    });
    return button;
  });
  const showMode = (mode: MusicBoxMode) => {
    for (const button of modeButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.musicBoxMode === mode));
    }
    sectionRow.replaceChildren(element(document, "span", "Section"));
    for (const name of controls.sections()) {
      const button = element(document, "button", name);
      button.setAttribute("data-music-box-section", name);
      button.addEventListener("click", () => controls.setSection(name));
      sectionRow.append(button);
    }
  };
  showMode(controls.mode);

  const midi = select(document, MUSIC_BOX_MIDI, "MIDI tune…");
  midi.setAttribute("data-music-box-midi", "");
  midi.addEventListener("change", () => {
    if (midi.value !== "") controls.playMidiAsset(midi.value);
  });
  const file = document.createElement("input");
  Object.assign(file, { type: "file", accept: ".mid,.midi" });
  file.setAttribute("data-music-box-file", "");
  file.setAttribute("aria-label", "Play a local MIDI file");
  file.addEventListener("change", async () => {
    const chosen = file.files?.[0];
    if (chosen !== undefined) controls.playMidiBytes(new Uint8Array(await chosen.arrayBuffer()));
  });

  const readout = element(document, "div", controls.readout());
  readout.setAttribute("data-music-box-readout", "");
  readout.setAttribute("aria-live", "off");

  panel.append(
    element(document, "strong", "Music box (KeyM)"),
    row(document, "Intensity", slider),
    row(document, "Style", styles),
    row(document, "Mode", ...modeButtons),
    sectionRow,
    row(document, "MIDI", midi),
    row(document, "File", file),
    readout,
  );
  const unmount = ui.mount("left", panel as unknown as UiElement);
  let shown = readout.textContent ?? "";
  return {
    update() {
      const text = controls.readout();
      if (text !== shown) readout.textContent = shown = text;
    },
    dispose() {
      unmount();
      style.remove();
    },
  };
}
