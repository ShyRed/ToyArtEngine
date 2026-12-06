/**
 * The co-op yard panel (M20 §13.1): an HTML panel in the `left` Overlay Slot with join buttons, one
 * Leave button per joined Local Player 2–4, a live readout of the Group Camera's Tick framing
 * (Players, distance, centre, at the limit or not) and a push / catchUp switch for the Keep-in-Frame
 * Rule. Sandbox code only, loaded on demand by Plugin "sandboxCoopYard" while the co-op yard is
 * loaded, so it adds nothing to the eager bundle. Elements carry `data-coop-yard-*` attributes for
 * tests.
 *
 * @module
 */

import type { LocalPlayerDevice, LocalPlayers, UiElement, World } from "@toyart/engine";
import type { GroupFramingState } from "@toyart/engine";
import type { KeepInFrameRule } from "./coop_yard.ts";

const PANEL_CSS = `
[data-coop-yard-panel] { pointer-events: auto; display: grid; gap: 6px; width: 240px;
  margin: 8px; padding: 8px 10px; border-radius: 10px; background: #fff4dee6; color: #3b3552;
  font: 12px system-ui, sans-serif; }
[data-coop-yard-panel] .coop-yard-row { display: flex; align-items: center; gap: 6px;
  flex-wrap: wrap; }
[data-coop-yard-panel] button { font: inherit; padding: 2px 8px; border-radius: 8px;
  border: 1px solid #b8a99a; background: #f6ebd9; color: inherit; }
[data-coop-yard-panel] button[aria-pressed=true] { background: #e8c98f; }
[data-coop-yard-readout] { font-variant-numeric: tabular-nums; white-space: pre-line; }
`;

/** How often the readout is refreshed while the panel is shown, ms. */
const READOUT_REFRESH_MS = 100;

/** The join buttons: label and the device the new Player gets. */
const JOIN_BUTTONS: readonly { id: string; label: string; device: LocalPlayerDevice }[] = [
  {
    id: "keyboardRight",
    label: "Join: right keyboard half",
    device: { kind: "keyboard", preset: "keyboardRightHand" },
  },
  { id: "none", label: "Join: no device", device: { kind: "none" } },
];

/** A mounted panel. */
interface CoopYardPanel {
  /** Rewrites the readout and the Player list when they changed. */
  update(): void;
  /** Removes the panel and its style. */
  dispose(): void;
}

/** The mounted panel of each Game. */
const mounted = new WeakMap<
  World,
  { panel: CoopYardPanel; timer: ReturnType<typeof setInterval> }
>();

/**
 * Shows or removes the panel to match `coopYard.panelShown` (Plugin "sandboxCoopYard" calls it when
 * the co-op yard loads or unloads); while shown, the readout refreshes every
 * {@link READOUT_REFRESH_MS}.
 */
export function showCoopYardPanel(world: World): void {
  const shown = world.resource("coopYard").panelShown;
  const current = mounted.get(world);
  if (!shown && current !== undefined) {
    clearInterval(current.timer);
    current.panel.dispose();
    mounted.delete(world);
  } else if (shown && current === undefined) {
    const panel = mountCoopYardPanel(world);
    if (panel === null) return;
    mounted.set(world, { panel, timer: setInterval(() => panel.update(), READOUT_REFRESH_MS) });
  }
}

/**
 * The readout text of a framing (pure, tested): Players joined, then the Group Camera's distance,
 * centre and whether it is at its limit; "no framing yet" before the first published Tick framing.
 */
export function coopYardReadout(
  players: number,
  max: number,
  framing: Readonly<GroupFramingState>,
): string {
  const head = `Players ${players}/${max}`;
  if (framing.tick === null) return `${head}\nno framing yet`;
  const { x, z } = framing.centre;
  return `${head}\ndistance ${framing.distance.toFixed(1)} m\n` +
    `centre ${x.toFixed(1)}, ${z.toFixed(1)}\nat limit ${framing.atLimit ? "yes" : "no"}`;
}

/** Creates an element with optional text. */
function element(document: Document, tag: string, text?: string): HTMLElement {
  const created = document.createElement(tag);
  if (text !== undefined) created.textContent = text;
  return created;
}

/** A row of children. */
function row(document: Document, ...children: HTMLElement[]): HTMLElement {
  const line = element(document, "div");
  line.className = "coop-yard-row";
  line.append(...children);
  return line;
}

/** Runs a Local Player change and logs a refusal (TAE3020) instead of throwing from a click. */
function attempt(what: string, change: () => void): void {
  try {
    change();
  } catch (error) {
    console.warn(`co-op yard: ${what} refused: ${error instanceof Error ? error.message : error}`);
  }
}

/** Mounts the panel in the `left` Overlay Slot; null when the Game has no document. */
function mountCoopYardPanel(world: World): CoopYardPanel | null {
  const ui = world.resource("ui");
  if (ui.document === null) return null;
  const document = ui.document as unknown as Document;
  const localPlayers: LocalPlayers = world.resource("localPlayers");
  const style = element(document, "style", PANEL_CSS);
  document.head.append(style);
  const panel = element(document, "section");
  panel.setAttribute("data-coop-yard-panel", "");
  panel.setAttribute("aria-label", "Co-op yard");

  const joins = JOIN_BUTTONS.map(({ id, label, device }) => {
    const button = element(document, "button", label);
    button.setAttribute("data-coop-yard-join", id);
    button.addEventListener("click", () => attempt("join", () => localPlayers.join(device)));
    return button;
  });

  const ruleButtons = (["push", "catchUp"] as const).map((rule) => {
    const button = element(document, "button", rule);
    button.setAttribute("data-coop-yard-rule", rule);
    button.addEventListener("click", () => {
      world.resource("coopYard").requestKeepInFrame(rule);
      showRule(rule);
    });
    return button;
  });
  const showRule = (rule: KeepInFrameRule) => {
    for (const button of ruleButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.coopYardRule === rule));
    }
  };
  const camera = world.query({ with: ["groupCamera"] }).entities[0];
  showRule(camera?.groupCamera.keepInFrame ?? "push");

  const leaveRow = row(document);
  let listedVersion = -1;
  const listPlayers = () => {
    if (listedVersion === localPlayers.version) return;
    listedVersion = localPlayers.version;
    leaveRow.replaceChildren();
    for (const player of localPlayers.players) {
      if (player.slot === 0) continue;
      const button = element(document, "button", `Leave P${player.slot + 1}`);
      button.setAttribute("data-coop-yard-leave", String(player.slot));
      button.addEventListener(
        "click",
        () => attempt("leave", () => localPlayers.leave(player.slot)),
      );
      leaveRow.append(button);
    }
  };
  listPlayers();

  const framing = world.resource("groupFraming");
  const readout = element(
    document,
    "div",
    coopYardReadout(localPlayers.count, localPlayers.max, framing),
  );
  readout.setAttribute("data-coop-yard-readout", "");
  readout.setAttribute("aria-live", "off");

  panel.append(
    element(document, "strong", "Co-op yard"),
    element(
      document,
      "span",
      "A face button on a free pad joins (Enter: the keyboard, while P1 is on a pad).",
    ),
    row(document, ...joins),
    leaveRow,
    row(document, element(document, "span", "Keep in frame"), ...ruleButtons),
    readout,
  );
  const unmount = ui.mount("left", panel as unknown as UiElement);
  let shown = readout.textContent ?? "";
  return {
    update() {
      listPlayers();
      const text = coopYardReadout(localPlayers.count, localPlayers.max, framing);
      if (text !== shown) readout.textContent = shown = text;
    },
    dispose() {
      unmount();
      style.remove();
    },
  };
}
