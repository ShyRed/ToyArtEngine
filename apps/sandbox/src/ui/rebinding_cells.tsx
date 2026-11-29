/**
 * Preact parts of the sandbox Controls Screen (M05 contract §16.6): a rebinding cell (a button
 * showing the current Glyph, or `engine.rebind.waiting` while it captures, which is then also its
 * accessible name) and the conflict row (`.toy-conflict`, `role="alert"`, Swap and Cancel, a
 * horizontal focus group of its own while it shows).
 *
 * Text comes from `ui.localization.t` at render time (the Screen re-renders on Binding and locale
 * changes), not from `data-toy-text`, because Preact owns these nodes. Only `@toyart/engine` and
 * `@toyart/engine/preact` are imported (no Preact hooks: state lives in UI cells).
 *
 * @module
 */

import type { Binding, BindingConflict, Input, UiRuntime } from "@toyart/engine";
import { useUi } from "@toyart/engine/preact";
import { cellControl, cellLabel, conflictText, type RebindRequest } from "./rebinding_actions.ts";

/** The id of a cell's button (`rebind-jump-keyboardMouse`, `rebind-move-up`). */
export function cellId(request: RebindRequest): string {
  return request.part === undefined
    ? `rebind-${request.target}-${request.device}`
    : `rebind-${request.target}-${request.part}`;
}

/** Arrow shown under each `move` part cell (decorative; the cell's name says the direction). */
const PART_ARROWS: Readonly<Record<string, string>> = {
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
};

/** What a cell shows: the waiting text, the target's Glyph, or one composite key (or "?"). */
function cellContent(
  ui: UiRuntime,
  request: RebindRequest,
  waiting: boolean,
  control: Binding | null,
) {
  if (waiting) return <span>{ui.localization.t("engine.rebind.waiting")}</span>;
  if (request.part === undefined) {
    return <toy-glyph action={request.target} device={request.device} label="none" />;
  }
  if (control === null) return <span aria-hidden="true">?</span>;
  return <toy-glyph control={String(control)} device="keyboardMouse" label="none" />;
}

/** One rebinding cell. */
export function RebindCell(props: {
  readonly input: Input;
  readonly request: RebindRequest;
  /** True while this cell waits for a control. */
  readonly waiting: boolean;
  readonly onActivate: (request: RebindRequest, cell: HTMLButtonElement) => void;
}) {
  const ui = useUi();
  const { input, request } = props;
  const control = cellControl(input, request);
  return (
    <button
      type="button"
      id={cellId(request)}
      class="toy-button toy-button--secondary sandbox-rebind-cell"
      aria-label={props.waiting
        ? ui.localization.t("engine.rebind.waiting")
        : cellLabel(ui, input, request)}
      data-rebind-target={request.target}
      data-rebind-device={request.device}
      onClick={(event) => props.onActivate(request, event.currentTarget)}
    >
      {cellContent(ui, request, props.waiting, control)}
      {request.part !== undefined && <span aria-hidden="true">{PART_ARROWS[request.part]}</span>}
    </button>
  );
}

/**
 * The conflict message with Swap (binding conflicts only) and Cancel. `groupRef` receives the row
 * when it mounts (the Screen declares it a horizontal focus group, so menu directions reach Swap,
 * and focuses Cancel through it) and null when it leaves.
 */
export function ConflictRow(props: {
  readonly conflict: BindingConflict;
  readonly onSwap: () => void;
  readonly onCancel: () => void;
  readonly groupRef: (row: HTMLElement | null) => void;
}) {
  const ui = useUi();
  return (
    <div class="sandbox-rebind-conflict" ref={props.groupRef}>
      <p class="toy-conflict toy-text" role="alert">{conflictText(ui, props.conflict)}</p>
      {props.conflict.kind === "binding" && (
        <button
          type="button"
          class="toy-button toy-button--primary"
          data-rebind-swap=""
          onClick={props.onSwap}
        >
          {ui.localization.t("rebind.swap")}
        </button>
      )}
      <button
        type="button"
        class="toy-button toy-button--secondary"
        data-rebind-cancel=""
        onClick={props.onCancel}
      >
        {ui.localization.t("rebind.cancel")}
      </button>
    </div>
  );
}
