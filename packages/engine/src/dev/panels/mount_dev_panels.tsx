/** @jsxImportSource preact */
/**
 * The lazy entry of the dev panels (M05 §15.2, DEV-13, DEV-20): mounts the dev console (Backquote)
 * and the dev tools panel (F2, with the M09 Network panel below it) into the ui runtime's `dev`
 * layer with Preact. Loaded only by the
 * gated dynamic import in `glue/ui_wiring.ts`, so neither Preact nor these components reach a
 * plain production build (`check:bundle` forbids this chunk and the panel markers there).
 *
 * The console holds the `blocked` Binding Context while it is open (the Game stops reacting), exits
 * pointer lock as an engine-caused exit (no pause Screen opens) and returns focus to the element
 * focused before it opened. The dev tools panel pushes no context: it is mouse-driven and its native
 * controls own their keys inside the dev layer (§8.7).
 *
 * @module
 */

import { mountPreact } from "@toyart/ui/preact";
import type { UiElement } from "@toyart/ui";
import type { DevPanels, DevPanelsHost } from "../dev_panels_host.ts";
import { ConsolePanel, createConsoleState } from "./console_panel.tsx";
import { DevToolsPanel } from "./dev_tools_panel.tsx";
import { NetworkPanel } from "./network_panel.tsx";

/** A panel's host element in the dev layer, and the Preact unmount of its content. */
interface MountedPanel {
  readonly element: UiElement;
  readonly unmount: () => void;
}

/** The focusable part of an element remembered before the console opened. */
interface Refocusable {
  readonly isConnected?: boolean;
  readonly inert?: boolean;
  focus?(): void;
}

/** Mounts nothing yet: the returned panels open on the first toggle. */
export function mountDevPanels(host: DevPanelsHost): DevPanels {
  const { game, devLayer } = host;
  const ui = game.ui;
  const document = ui.document;
  if (document === null) throw new Error("the dev panels need the Game's document");
  const consoleState = createConsoleState();
  let consolePanel: MountedPanel | null = null;
  let toolsPanel: MountedPanel | null = null;
  let releaseBlocked: (() => void) | null = null;
  let focusBefore: Refocusable | null = null;

  const mount = (content: Parameters<typeof mountPreact>[2], order: "first" | "last") => {
    const element = document.createElement("div");
    element.style.setProperty("pointer-events", "auto"); // layers are pointer-events: none
    if (order === "first") devLayer.prepend(element);
    else devLayer.append(element);
    const unmount = mountPreact(ui, element, content);
    return { element, unmount };
  };
  const unmount = (panel: MountedPanel | null) => {
    panel?.unmount();
    panel?.element.remove();
  };

  const closeConsole = () => {
    if (consolePanel === null) return;
    unmount(consolePanel);
    consolePanel = null;
    releaseBlocked?.();
    releaseBlocked = null;
    const previous = focusBefore;
    focusBefore = null;
    if (previous !== null && previous.isConnected !== false && previous.inert !== true) {
      previous.focus?.();
    }
  };
  const openConsole = () => {
    if (consolePanel !== null) return;
    focusBefore = (document.activeElement ?? null) as Refocusable | null;
    host.exitPointerLock();
    releaseBlocked = game.input.contexts.push("blocked", { reason: "devConsole" });
    consolePanel = mount(
      <ConsolePanel game={game} state={consoleState} onClose={closeConsole} />,
      "last",
    );
    const field = consolePanel.element.querySelector("input");
    (field as Refocusable | null)?.focus?.();
  };

  return {
    get consoleOpen() {
      return consolePanel !== null;
    },
    get toolsOpen() {
      return toolsPanel !== null;
    },
    toggleConsole() {
      if (consolePanel === null) openConsole();
      else closeConsole();
    },
    toggleTools() {
      if (toolsPanel !== null) {
        unmount(toolsPanel);
        toolsPanel = null;
        return;
      }
      // M09 §11.5: the Network panel sits below the dev tools, in the same docked host.
      toolsPanel = mount(
        <>
          <DevToolsPanel game={game} stylePresets={host.stylePresets} />
          <NetworkPanel game={game} />
        </>,
        "first",
      );
    },
    dispose() {
      closeConsole();
      unmount(toolsPanel);
      toolsPanel = null;
    },
  };
}
