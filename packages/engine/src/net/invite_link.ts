/**
 * Invite links (NET-29, M10 contract §11.3): `game.room.inviteLink()` is
 * `<origin><path>#join=CODE` while in a Room; once the engine's join through a `#join=CODE`
 * fragment succeeded (or found the Room gone), it removes `join=…` from the fragment with
 * `history.replaceState`, keeping every other fragment part (`#tab-guest` stays), so a reload or a
 * shared address does not join that Room again.
 *
 * Internal module.
 *
 * @module
 */

/** The parts of `location` an invite link is built from. */
export interface InviteLocation {
  readonly origin: string;
  readonly pathname: string;
}

/** `<origin><path>#join=CODE`, or null without a Join Code. */
export function inviteLinkOf(
  location: InviteLocation | null,
  joinCode: string | null,
): string | null {
  if (location === null || joinCode === null || joinCode === "") return null;
  return `${location.origin}${location.pathname}#join=${encodeURIComponent(joinCode)}`;
}

/**
 * The fragment without its `join` parameter: `#tab-guest&join=K7QP` → `#tab-guest`,
 * `#join=K7QP` → "". Other parameters keep their order and spelling.
 */
export function fragmentWithoutJoin(hash: string): string {
  const parts = hash.replace(/^#/, "").split("&").filter((part) => part !== "");
  const kept = parts.filter((part) => part !== "join" && !part.startsWith("join="));
  return kept.length === 0 ? "" : `#${kept.join("&")}`;
}

/** The browser globals the fragment removal uses (absent in headless Games and tests). */
interface PageGlobals {
  readonly location?: { readonly hash: string; readonly pathname: string; readonly search: string };
  readonly history?: {
    readonly state?: unknown;
    replaceState(data: unknown, unused: string, url?: string): void;
  };
}

/** Removes `join=…` from the page's fragment (§11.3); does nothing without one or outside a page. */
export function removeJoinFromPageFragment(scope: PageGlobals = globalThis as PageGlobals): void {
  const { location, history } = scope;
  if (location === undefined || history === undefined) return;
  const next = fragmentWithoutJoin(location.hash);
  if (next === location.hash) return;
  history.replaceState(history.state ?? null, "", `${location.pathname}${location.search}${next}`);
}

/** The page's origin and path, or null outside a page. */
export function pageInviteLocation(
  scope: { readonly location?: InviteLocation } = globalThis as { location?: InviteLocation },
): InviteLocation | null {
  const location = scope.location;
  return location === undefined ? null : { origin: location.origin, pathname: location.pathname };
}
