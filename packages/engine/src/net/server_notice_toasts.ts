/**
 * Server Notices as toasts (M17 §5.3): with `multiplayer.serverNotices` "toast" (the default) a
 * browser Game shows each notice an operator broadcast through `ui.toasts` (kind "info", announced
 * politely). Headless Games never call this.
 *
 * Internal module.
 *
 * @module
 */

import type { UiToasts } from "@toyart/ui";
import type { GameRoom } from "./game_room.ts";

/**
 * Shows every Server Notice of `room` as a toast until the returned function is called. `mode`
 * "none" installs nothing (the Game reads `game.room.onNotice` itself).
 */
export function installServerNoticeToasts(
  room: Pick<GameRoom, "onNotice">,
  toasts: Pick<UiToasts, "show">,
  mode: "toast" | "none",
): () => void {
  if (mode === "none") return () => {};
  return room.onNotice((notice) => {
    toasts.show({ text: notice.text });
  });
}
