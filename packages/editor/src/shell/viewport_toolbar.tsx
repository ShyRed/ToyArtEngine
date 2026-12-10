/** @jsxImportSource preact */
/**
 * The viewport toolbar (EDT-29, M22 §8.1): icon buttons floating at the viewport's top-left
 * (`role="toolbar"`, roving focus with the arrow keys): tools (select, move, rotate, scale and
 * the extension tools), space, snapping with its step menu, camera views, and the editor-only
 * Quality and Style previews.
 *
 * @module
 */

import type { VNode } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { QualityLevel } from "@toyart/render";
import type { SessionInternals } from "../session/editor_state.ts";
import { SHIPPED_PRESET_IDS } from "../style_panel/style_model.ts";
import { IconButton } from "../ui/icon_button.tsx";
import type { IconName } from "../ui/ui_imports.ts";
import { ActionButton } from "./action_button.tsx";
import { createViewPreviews } from "./view_previews.ts";

/** TUNED (M22 §8.1): the snapping step multipliers of the step menu. */
export const SNAP_SCALES: readonly number[] = [0.25, 0.5, 1, 2, 4];

/**
 * The Qualities of the preview menu, cheapest first. A local list, because the editor imports
 * `@toyart/render` for types only (M08 E7: a value import would pull the backend and three.js
 * into the editor's graph); the record keeps it complete when a Quality is added.
 */
const QUALITY_CHOICES: Readonly<Record<QualityLevel, true>> = {
  low: true,
  medium: true,
  high: true,
  ultra: true,
};
const QUALITY_LEVELS = Object.keys(QUALITY_CHOICES) as QualityLevel[];

/** Icons of the built-in extension tools (an extension tool without one shows `brush`). */
const TOOL_ICONS: Readonly<Record<string, IconName>> = {
  kitBrush: "kit-brush",
  grassBrush: "grass-brush",
  terrainBrush: "terrain-brush",
};

/** Moves focus between the toolbar's controls with the arrow keys (roving focus). */
export function rovingFocus(event: KeyboardEvent): void {
  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
  const bar = event.currentTarget as HTMLElement;
  const controls = [...bar.querySelectorAll<HTMLElement>("button, select")]
    .filter((control) => !(control as HTMLButtonElement).disabled);
  const at = controls.indexOf(event.target as HTMLElement);
  if (at === -1) return;
  event.preventDefault();
  const step = event.key === "ArrowRight" ? 1 : -1;
  controls[(at + step + controls.length) % controls.length].focus();
}

/** The viewport toolbar (Edit Mode only). */
export function ViewportToolbar({ internals }: { readonly internals: SessionInternals }): VNode {
  const { ui, host } = internals;
  const previews = useMemo(() => createViewPreviews(host), [host]);
  useEffect(() => () => {
    // A Test Run or closing the editor ends the previews.
    previews.restore();
    ui.qualityPreview.value = null;
  }, [previews]);
  const tool = ui.extensionTool.value === null ? ui.tool.value : null;
  const [current, setCurrent] = useState(previews.current());
  return (
    <div
      class="tae-viewport-toolbar"
      role="toolbar"
      aria-label="Viewport toolbar"
      onKeyDown={rovingFocus}
    >
      <ActionButton
        internals={internals}
        id="editor.toolSelect"
        icon="select"
        pressed={tool === "select"}
      />
      <ActionButton
        internals={internals}
        id="editor.toolMove"
        icon="move"
        pressed={tool === "move"}
      />
      <ActionButton
        internals={internals}
        id="editor.toolRotate"
        icon="rotate"
        pressed={tool === "rotate"}
      />
      <ActionButton
        internals={internals}
        id="editor.toolScale"
        icon="scale"
        pressed={tool === "scale"}
      />
      {internals.extensions.tools.map((extension) => (
        <IconButton
          key={extension.name}
          icon={TOOL_ICONS[extension.name] ?? "brush"}
          label={extension.title}
          action={`tool.${extension.name}`}
          pressed={ui.extensionTool.value === extension.name}
          onClick={() => {
            ui.extensionTool.value = ui.extensionTool.value === extension.name
              ? null
              : extension.name;
          }}
        />
      ))}
      <span class="tae-toolbar-separator" />
      <ActionButton
        internals={internals}
        id="editor.toggleSpace"
        icon={ui.space.value === "world" ? "globe" : "box"}
        pressed={ui.space.value === "local"}
      />
      <ActionButton
        internals={internals}
        id="editor.toggleSnap"
        icon="snap"
        pressed={ui.snap.value}
      />
      <select
        aria-label="Snapping step"
        value={String(ui.snapScale.value)}
        onChange={(event) =>
          ui.snapScale.value = Number((event.currentTarget as HTMLSelectElement).value)}
      >
        {SNAP_SCALES.map((scale) => <option key={scale} value={String(scale)}>{scale}×</option>)}
      </select>
      <span class="tae-toolbar-separator" />
      <ActionButton internals={internals} id="editor.viewPerspective" icon="camera" />
      <ActionButton internals={internals} id="editor.viewTop" icon="chevron-down" />
      <ActionButton internals={internals} id="editor.viewFront" icon="maximize" />
      <ActionButton internals={internals} id="editor.viewSide" icon="chevron-right" />
      <ActionButton internals={internals} id="editor.focus" icon="focus" />
      <span class="tae-toolbar-separator" />
      <select
        aria-label="Quality preview"
        value={current.quality ?? ""}
        onChange={(event) => {
          const value = (event.currentTarget as HTMLSelectElement).value;
          previews.quality(value === "" ? null : value as QualityLevel);
          ui.qualityPreview.value = value === "" ? null : value;
          setCurrent(previews.current());
        }}
      >
        <option value="">Game Quality</option>
        {QUALITY_LEVELS.map((level) => <option key={level} value={level}>{level}</option>)}
      </select>
      <select
        aria-label="Style preview"
        value={current.style ?? ""}
        onChange={(event) => {
          const value = (event.currentTarget as HTMLSelectElement).value;
          previews.style(value === "" ? null : value);
          setCurrent(previews.current());
        }}
      >
        <option value="">Level Style</option>
        {SHIPPED_PRESET_IDS.map((id) => <option key={id} value={id}>{id}</option>)}
      </select>
    </div>
  );
}
