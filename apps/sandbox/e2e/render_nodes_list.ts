/**
 * `M21_RENDER_NODES`: every new M21 post or lighting node and the sandbox page that exercises it
 * (M21 contract §20.1, "Every new post or lighting node has a forced-WebGL2 smoke Frame").
 * `render_nodes.e2e.ts` opens each entry's Level at its Quality (with its style), checks for a
 * non-black, error-free Frame, and reuses one page for consecutive entries on the same Level;
 * `render_nodes_list_test.ts` keeps the list equal to the contract's. A module of its own without
 * Playwright, so the list test runs under the unit test permissions. Not a test file.
 *
 * @module
 */

/** One node and the page that draws it. */
export interface RenderNodeCase {
  /** camelCase id (the e2e step name). */
  readonly id: string;
  /** The node's name in the contract's §20.1 list. */
  readonly label: string;
  /** `?level=` name or a `level.*` Asset ID. */
  readonly level: string;
  readonly quality: "low" | "medium" | "high" | "ultra";
  /** A JSON StyleSpec applied with `__toyart.setStyle` (a uniform change, no rebuild). */
  readonly style?: unknown;
  /** Why this page draws the node. */
  readonly why: string;
}

/** The Diorama preset with the given overrides. */
function diorama(overrides: Record<string, unknown>): unknown {
  return { blend: { diorama: 1 }, overrides };
}

/** Every M21 node, grouped by Level so the e2e reuses pages. */
export const M21_RENDER_NODES: readonly RenderNodeCase[] = [
  {
    id: "smaa",
    label: "SMAA",
    level: "referenceDiorama",
    quality: "medium",
    why: "WebGL2 at medium resolves SMAA instead of MSAA (§7)",
  },
  {
    id: "environment",
    label: "environment",
    level: "referenceDiorama",
    quality: "high",
    style: diorama({ lighting: { environment: { intensity: 1, reflection: 1 } } }),
    why: "the SH probe and environment-map terms at full weight (§5)",
  },
  {
    id: "godRays",
    label: "god rays",
    level: "referenceDiorama",
    quality: "high",
    style: diorama({ shafts: { strength: 1 } }),
    why: "the screen-space god-ray stage runs at high with shafts on (§6.2)",
  },
  {
    id: "contactShadows",
    label: "contact shadows",
    level: "referenceDiorama",
    quality: "ultra",
    why: "screen-space contact shadows run at ultra only (§8)",
  },
  {
    id: "cascades",
    label: "cascades",
    level: "thirdpersonPark",
    quality: "high",
    why: "the follow rig at medium and above uses two shadow cascades (§8.1)",
  },
  {
    id: "pcss",
    label: "PCSS",
    level: "thirdpersonPark",
    quality: "ultra",
    why: "the PCSS shadow filter runs at ultra (§8.1)",
  },
  {
    id: "bakes",
    label: "bakes",
    level: "level.procgen-village",
    quality: "high",
    why: "generated Kit Pieces and buildings sample their family's Texture Bake (§11)",
  },
  {
    id: "shaftCards",
    label: "shaft cards",
    level: "lookGlade",
    quality: "low",
    why: "the Glade's shaftCard Entities draw at low instead of god rays (§6.3)",
  },
  {
    id: "grass",
    label: "grass",
    level: "lookGlade",
    quality: "high",
    why: "the Glade's Grass Field around the path (§12)",
  },
  {
    id: "impostors",
    label: "Impostors",
    level: "lookGlade",
    quality: "high",
    why: "the Glade's trees beyond 35 m are Impostor cards (§13)",
  },
  {
    id: "figures",
    label: "figures",
    level: "toyFigureCrowd",
    quality: "high",
    why: "every archetype of the Toy Figure crowd, skinned, with Face Decals (§15)",
  },
];

/**
 * Whether `look_targets.e2e.ts` must capture the entry on its own: an entry with a style does; one
 * without is the same page at the same Quality as that Quality's check, whose capture already
 * showed a drawn Frame with no error, so it is covered by that check (one capture fewer per entry
 * on SwiftShader, where a `high` capture of the Glade takes minutes on a runner).
 */
export function needsOwnCapture(node: RenderNodeCase): boolean {
  return node.style !== undefined;
}
