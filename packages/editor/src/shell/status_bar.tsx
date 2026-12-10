/** @jsxImportSource preact */
/**
 * The status bar (EDT-29, M22 §8.2): a 24 px bar under the docks. It reads `EditorHost.status`
 * each animation frame and re-renders only when its text changes.
 *
 * @module
 */

import type { VNode } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { SessionInternals } from "../session/editor_state.ts";
import { Icon } from "../ui/icon.tsx";
import { FpsAverage, NO_STATUS, type StatusText, statusText } from "./status_model.ts";

/** The status text now. */
function readStatus(internals: SessionInternals, average: FpsAverage, now: number): StatusText {
  const { ui, session, host } = internals;
  const source = host.status ?? NO_STATUS;
  return statusText(source, {
    selected: session.selection.uids.peek().length,
    snap: ui.snap.peek(),
    snapScale: ui.snapScale.peek(),
    qualityPreview: ui.qualityPreview.peek(),
    sinceSave: session.commands.sinceSave.peek(),
    fps: average.add(source.fps(), now),
  });
}

/** The status bar. */
export function StatusBar({ internals }: { readonly internals: SessionInternals }): VNode {
  const [text, setText] = useState<StatusText>(() => readStatus(internals, new FpsAverage(), 0));
  useEffect(() => {
    const view = internals.host.container?.ownerDocument?.defaultView;
    if (view === null || view === undefined) return;
    const average = new FpsAverage();
    let last = "";
    let frame = 0;
    const tick = (now: number) => {
      const next = readStatus(internals, average, now);
      const key = JSON.stringify(next);
      if (key !== last) {
        last = key;
        setText(next);
      }
      frame = view.requestAnimationFrame(tick);
    };
    frame = view.requestAnimationFrame(tick);
    return () => view.cancelAnimationFrame(frame);
  }, [internals]);
  return (
    <div class="tae-status-bar" role="status" aria-label="Editor status">
      <span data-status="selection">{text.selection}</span>
      <span data-status="snap">
        <Icon name="snap" /> {text.snap}
      </span>
      <span data-status="quality">{text.quality}</span>
      <span data-status="fps">{text.fps}</span>
      <span data-status="connection">
        <Icon name={text.connection === "Offline" ? "wifi-off" : "wifi"} /> {text.connection}
      </span>
      <span data-status="unsaved" data-dirty={text.unsaved !== "Saved" ? "true" : undefined}>
        {text.unsaved}
      </span>
      <span data-status="jobs" title={text.jobsDetail || undefined}>{text.jobs}</span>
    </div>
  );
}
