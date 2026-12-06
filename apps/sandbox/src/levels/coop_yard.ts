/**
 * Plugin "sandboxCoopYard" (M20 §13.1): the co-op yard Level (`content/levels/coop-yard.level.json`,
 * `?level=coopYard`), a three-quarter yard with a Group Camera for up to four Local Players.
 *
 * - The sandbox Project allows four Local Players (`localPlayers: { max: 4, joining: false }`), and
 *   this Plugin opens drop-in joins only while the co-op yard is the current Level, so a pad press
 *   in any other sandbox Level reaches Player 1 exactly as before M20 (the M05 device tests rely on
 *   it). Joins open and close in a Frame phase (`preRender`), never inside a Tick (TAE3019).
 * - The yard's panel (`coop_yard_panel.ts`, loaded on demand) shows join and leave buttons, the
 *   Group Camera's framing numbers and a push / catchUp switch. It mounts in browser Games while the
 *   yard is loaded; headless Games have no document, so nothing mounts there.
 * - `coopYard.requestKeepInFrame(rule)` switches the yard camera's Keep-in-Frame Rule at the next
 *   Tick (the panel's switch and tests use it), so the change is simulation state like any other.
 *
 * {@link COOP_YARD} names the coordinates of the Level document that the recording script and the
 * tests use.
 *
 * @module
 */

import {
  definePlugin,
  defineResource,
  defineSystem,
  type ResourceData,
  type World,
} from "@toyart/engine";

/** The Level name of the co-op yard (`?level=coopYard`). */
export const COOP_YARD_LEVEL = "coopYard";

/** Key coordinates of the co-op yard (World Positions, meters). */
export const COOP_YARD = {
  /** Half extents of the walkable lawn inside the perimeter walls. */
  halfX: 32,
  halfZ: 14,
  /** Spawn Points: "default" (Player 1) and "player2". */
  spawn: { x: -1.5, y: 0.5, z: 3 },
  spawn2: { x: 1.5, y: 0.5, z: 3 },
  /** The long fence runs along X at this z, from -fenceHalfX to fenceHalfX. */
  fenceZ: -5,
  fenceHalfX: 26,
  /** Each low deck (one per end) spans |x| from deckInnerX to deckOuterX, z from deckFromZ to deckToZ. */
  deckInnerX: 24,
  deckOuterX: 31.5,
  deckFromZ: -13.5,
  deckToZ: -7,
  deckTop: 1,
} as const;

/** A Keep-in-Frame Rule of the `groupCamera` Component. */
export type KeepInFrameRule = "push" | "catchUp";

/** What the Resource holds. */
export interface CoopYardState {
  /** A rule switch asked for by `requestKeepInFrame`, applied at the next Tick. */
  pendingRule: KeepInFrameRule | null;
  /** True while the yard panel is mounted (browser Games in the yard only). */
  panelShown: boolean;
  /** Switches the yard camera's Keep-in-Frame Rule at the next Tick. */
  requestKeepInFrame(rule: KeepInFrameRule): void;
}

/** Resource "coopYard": the panel state and the Keep-in-Frame switch. */
export const CoopYard = defineResource("coopYard", {
  doc: "Co-op yard: panelShown, and requestKeepInFrame('push' | 'catchUp') for the yard camera.",
  create: (): CoopYardState => {
    const state: CoopYardState = {
      pendingRule: null,
      panelShown: false,
      requestKeepInFrame(rule) {
        state.pendingRule = rule;
      },
    };
    return state;
  },
});

declare module "@toyart/engine" {
  interface ResourceTypes {
    coopYard: ResourceData<typeof CoopYard>;
  }
}

/** True while the co-op yard is the current Level. */
function inCoopYard(world: World): boolean {
  return world.resource("level").current === COOP_YARD_LEVEL;
}

/** Opens joins in the yard and closes them elsewhere; mounts or removes the panel. */
const coopYardFrame = defineSystem({
  doc:
    "Opens Local Player joins while the co-op yard is loaded (closed elsewhere) and shows its panel.",
  phase: "preRender",
  run(world) {
    const inYard = inCoopYard(world);
    const localPlayers = world.resource("localPlayers");
    if (localPlayers.max > 1 && localPlayers.joining !== inYard) localPlayers.joining = inYard;
    const yard = world.resource("coopYard");
    if (yard.panelShown === inYard || world.resource("ui").document === null) return;
    yard.panelShown = inYard;
    import("./coop_yard_panel.ts").then((panel) => panel.showCoopYardPanel(world)).catch(
      (error: unknown) => console.error(`The co-op yard panel failed to load: ${String(error)}`),
    );
  },
});

/** Applies a requested Keep-in-Frame Rule to every Group Camera of the yard. */
const coopYardRule = defineSystem({
  doc: "Applies coopYard.requestKeepInFrame() to the yard's Group Camera at the next Tick.",
  phase: "preTick",
  queries: { cameras: { with: ["groupCamera"] } },
  run(world, { queries }) {
    const yard = world.resource("coopYard");
    const rule = yard.pendingRule;
    if (rule === null) return;
    yard.pendingRule = null;
    if (!inCoopYard(world)) return;
    const cameras = queries.cameras.entities;
    for (let i = 0; i < cameras.length; i++) cameras[i].groupCamera.keepInFrame = rule;
  },
});

/** Plugin "sandboxCoopYard": joins in the co-op yard, its panel and the Keep-in-Frame switch. */
export const sandboxCoopYard = definePlugin({
  name: "sandboxCoopYard",
  doc: "The co-op yard: opens Local Player joins there, shows its panel and switches push/catchUp.",
  resources: [CoopYard],
  systems: { coopYardFrame, coopYardRule },
});
