/** @jsxImportSource preact */
/**
 * The shell's small dialogs (M08 §21.4): `prompt` (text) and `confirm` (yes/no), opened through
 * `SessionInternals.prompt` / `confirm`. Built into the page, never `window.prompt`.
 *
 * @module
 */

import type { VNode } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { DialogRequest } from "../session/editor_state.ts";

/** The open dialog. */
export function EditorDialog({ request }: { readonly request: DialogRequest }): VNode {
  const [text, setText] = useState(request.name === "prompt" ? request.initial : "");
  const first = useRef<HTMLInputElement & HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const cancel = () => {
    if (request.name === "prompt") request.resolve(null);
    else request.resolve(false);
  };
  return (
    <div class="tae-modal">
      <div
        class="tae-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={request.title}
        data-editor-dialog={request.name}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") cancel();
        }}
      >
        <strong>{request.title}</strong>
        {request.name === "prompt"
          ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                request.resolve(text);
              }}
            >
              <input
                ref={first}
                type="text"
                aria-label={request.title}
                value={text}
                onInput={(event) => setText((event.currentTarget as HTMLInputElement).value)}
              />
              <button type="submit">OK</button>
              <button type="button" onClick={cancel}>Cancel</button>
            </form>
          )
          : (
            <div>
              <p>{request.message}</p>
              <button type="button" onClick={() => request.resolve(true)}>Yes</button>
              <button ref={first} type="button" onClick={cancel}>No</button>
            </div>
          )}
      </div>
    </div>
  );
}
