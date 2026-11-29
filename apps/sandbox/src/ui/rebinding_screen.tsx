/**
 * The sandbox Controls Screen (M05 contract §16.6, §18.5, exit criterion 3): a Preact Screen,
 * loaded on demand by the pause Screen's "Controls" button, so Preact never reaches the eager
 * bundle. It imports only `@toyart/engine` and `@toyart/engine/preact`.
 *
 * Focus groups, in order:
 *
 * 1. a two-column grid (keyboard, gamepad) with one row per Action of {@link REBIND_ACTIONS};
 * 2. the four keys of the `move` keyboard composite (up, down, left, right; horizontal), each
 *    rebinding one part with `rebind("move", key, { part })`;
 * 3. the `move` gamepad Choice Stepper (left stick or D-pad), the Binding Preset Choice Stepper and
 *    "Reset all" (behind `ui.confirm`).
 *
 * While a conflict row (`role="alert"`, Swap and Cancel) shows, it is a fourth, horizontal group.
 *
 * Activating a cell captures the next control of its device kind (announced; the cell's name is the
 * waiting text meanwhile); a conflict shows the row, Back cancels it (instead of closing the
 * Screen), and resolving it returns focus to the cell. The outcome is announced. Every change
 * persists through the settings write-back. The Choice Steppers are built through `host.ui`, so
 * they are disposed with the Screen; only the Preact tree needs its own unmount.
 *
 * @module
 */

import {
  type Binding,
  type BindingConflict,
  choiceStepper,
  defineScreen,
  type FocusGroup,
  type Input,
  type UiCell,
  type UiElement,
} from "@toyart/engine";
import { mountPreact, useBound, useUi } from "@toyart/engine/preact";
import {
  applyRebind,
  captureRebind,
  cellLabel,
  MOVE_PARTS,
  type MoveGamepadChoice,
  moveGamepadChoice,
  REBIND_ACTIONS,
  type RebindRequest,
  setMoveGamepad,
  targetName,
} from "./rebinding_actions.ts";
import { cellId, ConflictRow, RebindCell } from "./rebinding_cells.tsx";

/** What the Controls Screen shows besides the Bindings themselves. */
interface ControlsState {
  /** Id of the cell waiting for a control, or null. */
  readonly waiting: string | null;
  /** The unresolved conflict of the last capture, or null. */
  readonly conflict: {
    readonly request: RebindRequest;
    readonly binding: Binding;
    readonly conflict: BindingConflict;
  } | null;
}

const IDLE: ControlsState = { waiting: null, conflict: null };

/** Binding Presets offered by the preset Choice Stepper. */
const PRESETS = ["default", "keyboardLeftHand", "keyboardRightHand", "gamepadLeftHalf"] as const;
type PresetName = (typeof PRESETS)[number];

/** The preset the stepper shows (a Game-defined preset it does not offer shows "default"). */
function presetChoice(name: string): PresetName {
  return PRESETS.find((preset) => preset === name) ?? "default";
}

const ROW_STYLE =
  "display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 0.5rem; align-items: center;";
const MOVE_STYLE = "display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center;";

/** What the Controls component needs from the Screen. */
interface ControlsProps {
  readonly input: Input;
  readonly state: UiCell<ControlsState>;
  readonly onActivate: (request: RebindRequest, cell: HTMLButtonElement) => void;
  readonly onSwap: () => void;
  readonly onCancel: () => void;
  readonly onResetAll: () => void;
  /** Declares the conflict row a focus group while it shows. */
  readonly conflictGroup: (row: HTMLElement | null) => void;
}

/** The Screen content; re-renders when Bindings, the locale or the state change. */
function Controls(props: ControlsProps) {
  const ui = useUi();
  const { input } = props;
  useBound(() => input.bindings.version);
  useBound(() => ui.localization.version);
  const state = useBound(() => props.state.value);
  const t = (key: string) => ui.localization.t(key);
  const cell = (request: RebindRequest) => (
    <RebindCell
      input={input}
      request={request}
      waiting={state.waiting === cellId(request)}
      onActivate={props.onActivate}
    />
  );
  return (
    <>
      <h1 class="toy-heading" data-toy-screen-title="">{t("rebind.title")}</h1>
      <div class="toy-text" style={ROW_STYLE} aria-hidden="true">
        <span>{t("rebind.action")}</span>
        <span>{t("rebind.keyboard")}</span>
        <span>{t("rebind.gamepad")}</span>
      </div>
      <ul class="toy-list" role="list" data-rebind-group="actions">
        {REBIND_ACTIONS.map((target) => (
          <li key={target} style={ROW_STYLE}>
            <span class="toy-text">{targetName(ui, target)}</span>
            {cell({ target, device: "keyboardMouse" })}
            {cell({ target, device: "gamepad" })}
          </li>
        ))}
      </ul>
      <ul class="toy-list" role="list" data-rebind-group="move">
        <li style={MOVE_STYLE}>
          <span class="toy-text">{targetName(ui, "move")}</span>
          {MOVE_PARTS.map((part) => cell({ target: "move", device: "keyboardMouse", part }))}
        </li>
      </ul>
      {state.conflict !== null && (
        <ConflictRow
          conflict={state.conflict.conflict}
          onSwap={props.onSwap}
          onCancel={props.onCancel}
          groupRef={props.conflictGroup}
        />
      )}
      <ul class="toy-list" role="list" data-rebind-group="options">
        <li data-rebind-stepper="move" />
        <li data-rebind-stepper="preset" />
        <li>
          <button type="button" class="toy-button toy-button--danger" onClick={props.onResetAll}>
            {t("rebind.resetAll")}
          </button>
        </li>
      </ul>
    </>
  );
}

/** The Controls Screen, pushed over the pause Screen. */
export const controlsScreen = defineScreen({
  name: "controls",
  doc: "Rebinding: keyboard and gamepad cells per Action, the move keys, presets, reset.",
  mount(host) {
    const input = host.world.resource("input");
    const state = host.ui.cell<ControlsState>(IDLE, { label: "sandbox.controlsState" });
    const t = (key: string) => host.ui.localization.t(key);
    /** The cell of the pending capture or conflict; focus returns to it. */
    let activeCell: HTMLElement | null = null;
    /** The conflict row's focus group while it shows. */
    let conflictGroup: FocusGroup | null = null;
    const settle = (): void => {
      activeCell?.focus();
      activeCell = null;
      state.set(IDLE);
    };
    const activate = async (request: RebindRequest, cell: HTMLButtonElement): Promise<void> => {
      if (state.value.waiting !== null) return;
      activeCell = cell;
      state.set({ waiting: cellId(request), conflict: null });
      host.ui.announce(t("engine.rebind.waiting"));
      const outcome = await captureRebind(input, request, cell);
      if (outcome.kind === "applied") host.ui.announce(cellLabel(host.ui, input, request));
      if (outcome.kind === "cancelled") host.ui.announce(t("rebind.unchanged"));
      if (outcome.kind !== "conflict") return settle();
      state.set({
        waiting: null,
        conflict: { request, binding: outcome.binding, conflict: outcome.conflicts[0] },
      });
    };
    const swap = (): void => {
      const pending = state.value.conflict;
      if (pending !== null) {
        applyRebind(input, pending.request, pending.binding, "swap");
        host.ui.announce(cellLabel(host.ui, input, pending.request));
      }
      settle();
    };
    const cancelConflict = (): void => {
      host.ui.announce(t("rebind.unchanged"));
      settle();
    };
    /** The conflict row came or went: declare it a horizontal group and focus Cancel (its last item). */
    const declareConflictGroup = (row: HTMLElement | null): void => {
      conflictGroup?.dispose();
      conflictGroup = null;
      if (row === null) return;
      conflictGroup = host.focusGroup(row as unknown as UiElement, { orientation: "horizontal" });
      conflictGroup.focusIndex(conflictGroup.items.length - 1);
    };
    const resetAll = async (): Promise<void> => {
      if (await host.ui.confirm({ titleKey: "rebind.resetAllConfirm" })) input.bindings.reset();
    };
    const unmount = mountPreact(
      host.ui,
      host.element,
      <Controls
        input={input}
        state={state}
        onActivate={(request, cell) => void activate(request, cell)}
        onSwap={swap}
        onCancel={cancelConflict}
        onResetAll={() => void resetAll()}
        conflictGroup={declareConflictGroup}
      />,
    );
    const moveStepper = choiceStepper<MoveGamepadChoice>(host.ui, {
      labelKey: "rebind.moveGamepad",
      choices: [
        { value: "Gamepad.LeftStick", key: "rebind.stick" },
        { value: "Gamepad.DPad", key: "rebind.dpad" },
      ],
      value: () => moveGamepadChoice(input),
      onChange: (choice) => setMoveGamepad(input, choice),
    });
    const presetStepper = choiceStepper<PresetName>(host.ui, {
      labelKey: "rebind.preset",
      choices: PRESETS.map((name) => ({ value: name, key: `preset.${name}` })),
      value: () => presetChoice(input.bindings.preset),
      onChange: (name) => input.bindings.applyPreset(name),
    });
    const part = (selector: string): UiElement => host.element.querySelector(selector)!;
    part('[data-rebind-stepper="move"]').append(moveStepper.element);
    part('[data-rebind-stepper="preset"]').append(presetStepper.element);
    host.focusGroup(part('[data-rebind-group="actions"]'), { orientation: "grid", columns: 2 });
    host.focusGroup(part('[data-rebind-group="move"]'), { orientation: "horizontal" });
    host.focusGroup(part('[data-rebind-group="options"]'));
    return {
      // Back while the conflict row shows cancels the conflict instead of closing the Screen.
      onBack() {
        if (state.value.conflict === null) return false;
        cancelConflict();
        return true;
      },
      dispose() {
        conflictGroup?.dispose();
        unmount();
      },
    };
  },
});
