/** @jsxImportSource preact */
/**
 * The Level settings panel (EDT-24, M08 §13.2): the settings of the Edit State, each change one
 * `setLevelSettingsCommand`; bounds and the kill plane are drawn as editor lines while it is open.
 * The Level Recipe has its own Generation section (EDT-11, M12 §14).
 *
 * @module
 */

import type { ReadonlySignal } from "@preact/signals";
import type { Perspective, Vec3 } from "@toyart/core";
import type { VNode } from "preact";
import { useEffect, useState } from "preact/hooks";
import { contentStateOf } from "../save/content_state.ts";
import { contentTools } from "../save/content_tools.ts";
import { LEVEL_CAMERA_RIGS, type LevelCameraRig, type LevelSettings } from "@toyart/world";
import type { ContentContext, ContentPanel } from "../save/seams.ts";
import { drawLevelSettings, levelSettingsCommand } from "./level_settings_model.ts";
import { NEW_LEVEL_PERSPECTIVES } from "./new_level.ts";
import { GenerationSection } from "../generation/generation_section.tsx";

/** The working settings: the session's when it tracks them, else the base document's. */
export function workingSettings(context: ContentContext): LevelSettings {
  const session = context.session as { levelSettings?: ReadonlySignal<LevelSettings> };
  return session.levelSettings?.value ?? contentStateOf(context).settings();
}

/** A number input that commits on change. */
function NumberField(props: {
  readonly label: string;
  readonly value: number | undefined;
  readonly onCommit: (value: number | undefined) => void;
}): VNode {
  return (
    <label>
      {props.label}
      <input
        type="number"
        step="any"
        value={props.value ?? ""}
        onChange={(event) => {
          const text = event.currentTarget.value;
          props.onCommit(text === "" ? undefined : Number(text));
        }}
      />
    </label>
  );
}

const ZERO: Vec3 = { x: 0, y: 0, z: 0 };

function LevelSettingsView(props: { readonly context: ContentContext }): VNode {
  const { context } = props;
  const settings = workingSettings(context);
  const [problems, setProblems] = useState<Readonly<Record<string, string>>>({});
  const apply = (patch: Partial<LevelSettings>) => {
    const result = levelSettingsCommand(contentTools(), patch);
    if (result.ok) {
      setProblems({});
      context.session.commands.run(result.command);
    } else {
      setProblems(result.problems);
    }
  };
  useEffect(() => {
    // Editor lines while the panel is open: redrawn every Frame (Ticks are held in Edit Mode).
    let frame = 0;
    const draw = () => {
      const debug = context.host.world.resource("debugDraw");
      drawLevelSettings(debug, workingSettings(context));
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [context]);
  const bounds = settings.bounds;
  const setBound = (end: "min" | "max", axis: keyof Vec3, value: number | undefined) => {
    const current = bounds ?? { min: ZERO, max: ZERO };
    apply({ bounds: { ...current, [end]: { ...current[end], [axis]: value ?? 0 } } });
  };
  return (
    <section aria-label="Level settings">
      <label>
        Perspective
        <select
          value={settings.perspective ?? ""}
          onChange={(event) => apply({ perspective: event.currentTarget.value as Perspective })}
        >
          <option value="" disabled>(Game default)</option>
          {NEW_LEVEL_PERSPECTIVES.map((value) => <option key={value} value={value}>{value}
          </option>)}
        </select>
      </label>
      <label>
        Default spawn point
        <input
          type="text"
          value={settings.spawnPoint ?? "default"}
          aria-invalid={problems.spawnPoint !== undefined}
          onChange={(event) => apply({ spawnPoint: event.currentTarget.value })}
        />
      </label>
      <NumberField
        label="Kill plane Y (m)"
        value={settings.killPlaneY}
        onCommit={(value) => apply({ killPlaneY: value })}
      />
      <fieldset>
        <legend>Bounds (m)</legend>
        {(["min", "max"] as const).map((end) =>
          (["x", "y", "z"] as const).map((axis) => (
            <NumberField
              key={`${end}-${axis}`}
              label={`${end} ${axis}`}
              value={bounds?.[end][axis]}
              onCommit={(value) => setBound(end, axis, value)}
            />
          ))
        )}
      </fieldset>
      <label>
        Camera rig
        <select
          value={settings.cameraRig ?? ""}
          onChange={(event) =>
            apply({
              cameraRig: (event.currentTarget.value || undefined) as LevelCameraRig | undefined,
            })}
        >
          <option value="">(camera's own)</option>
          {LEVEL_CAMERA_RIGS.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <label>
        Music (Asset ID)
        <input
          type="text"
          value={settings.music ?? ""}
          aria-invalid={problems.music !== undefined}
          onChange={(event) => apply({ music: event.currentTarget.value || null })}
        />
      </label>
      <GenerationSection context={context} settings={settings} />
      {Object.entries(problems).map(([key, message]) => <p key={key} role="alert">{message}</p>)}
    </section>
  );
}

/** The Level settings panel (right dock). */
export const LEVEL_SETTINGS_PANEL: ContentPanel = {
  name: "levelSettings",
  title: "Level settings",
  dock: "right",
  render: (context) => <LevelSettingsView context={context} />,
};
