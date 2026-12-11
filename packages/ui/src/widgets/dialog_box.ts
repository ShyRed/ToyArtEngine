/**
 * The dialogue box v2 view (UI-24, M22 contract §15.1), built into a Screen's element: a bottom
 * panel with the portrait in a rounded frame on the left, the speaker plate (the name over
 * `--toy-dialog-plate-bg`), the line typing at `TYPEWRITER_CPS` and the choices as a list once the
 * line finished. The Screen `engine.kit.dialogue` mounts it; it knows nothing of dialogue documents.
 *
 * - **Confirm.** `confirm()` while the line types shows the whole line; afterwards it does nothing
 *   (the choices take confirms). A click or tap anywhere in the box while typing does the same; the
 *   line is the focused item while it types, so `menuConfirm` reaches it.
 * - **Portrait.** `portrait` undefined: no frame. `""`: the frame shows the speaker's initial (a
 *   portrait still rendering). A URL: the image, the initial behind it.
 * - **Speaker colour.** `speakerColor` names a semantic token (`"accent"` for
 *   `--toy-color-accent`, or a full `--toy-…` name); it tints the plate's edge and the frame ring.
 *
 * @module
 */

import type { UiElement } from "../dom/ui_dom.ts";
import type { UiRuntime } from "../ui_runtime_types.ts";
import { ensureDialogueCss } from "./dialogue_css.ts";
import { graphemesOf, typewriter } from "./typewriter.ts";

/** One choice button of a dialogue box. */
export interface DialogBoxChoice {
  /** Passed to `choose`. */
  readonly id: string;
  /** String Table key of the button text. */
  readonly textKey: string;
}

/** Options of {@link dialogBox}. */
export interface DialogBoxOptions {
  /** String Table key of the speaker's name; no plate without it. */
  readonly speakerKey?: string;
  /** String Table key of the line. */
  readonly textKey: string;
  /** The portrait image URL (see the module doc). */
  readonly portrait?: string;
  /** A semantic colour token for the speaker (see the module doc). */
  readonly speakerColor?: string;
  /** The choices shown after the line, in order. */
  readonly choices: readonly DialogBoxChoice[];
  /** Called with the chosen id. */
  choose(id: string): void;
  /**
   * Called in the write pass that adds the choice list (the Screen declares its focus group and
   * focuses the first choice there).
   */
  choicesShown?(list: UiElement): void;
}

/** A mounted dialogue box. */
export interface DialogBox {
  /** The line element, focusable while the line types. */
  readonly line: UiElement;
  /** True while the line is still typing. */
  readonly typing: boolean;
  /** Shows the whole line when it is typing; true when it did. */
  confirm(): boolean;
  /** Stops typing and removes listeners (the Screen's element goes with the Screen). */
  dispose(): void;
}

/** The typewriter's name in logs and automation (a developer label, never shown). */
const TYPEWRITER_LABEL = "dialogBox.line";

/** The CSS value of a speaker colour token name. */
export function speakerColorValue(token: string): string {
  return token.startsWith("--") ? `var(${token})` : `var(--toy-color-${token})`;
}

/** Builds the dialogue box into `container` (see the module doc). */
export function dialogBox(
  ui: UiRuntime,
  container: UiElement,
  options: DialogBoxOptions,
): DialogBox {
  const document = ui.document;
  if (document === null) throw new Error("dialogBox needs a document");
  ensureDialogueCss(ui);
  const element = (tag: string, className: string): UiElement => {
    const created = document.createElement(tag);
    created.setAttribute("class", className);
    return created;
  };
  container.classList.add("toy-dialog", "toy-dialog--v2");
  if (options.speakerColor !== undefined) {
    container.style.setProperty("--toy-dialog-speaker", speakerColorValue(options.speakerColor));
  }
  const speakerName = options.speakerKey === undefined ? "" : ui.localization.t(options.speakerKey);
  if (options.portrait !== undefined) container.append(portraitFrame(ui, options, speakerName));

  const body = element("div", "toy-dialog__body");
  if (options.speakerKey !== undefined) {
    const plate = element("h2", "toy-heading toy-dialog__plate");
    plate.setAttribute("data-toy-screen-title", "");
    plate.setAttribute("data-toy-text", options.speakerKey);
    body.append(plate);
  }
  const line = element("div", "toy-dialog__line");
  line.setAttribute("data-toy-focusable", "");
  line.setAttribute("tabindex", "0");
  body.append(line);
  container.append(body);

  let choicesShown = false;
  // A function declaration: reduced motion finishes the line while `typewriter` is created.
  function showChoices(): void {
    if (choicesShown) return;
    choicesShown = true;
    line.removeAttribute("data-toy-focusable");
    line.setAttribute("tabindex", "-1");
    if (options.choices.length === 0) return;
    const list = element("ul", "toy-list toy-dialog__actions");
    list.setAttribute("role", "list");
    options.choices.forEach((choice, index) => {
      const button = element("button", "toy-button toy-button--secondary");
      button.setAttribute("type", "button");
      button.setAttribute("data-toy-action", choice.id);
      button.setAttribute("tabindex", index === 0 ? "0" : "-1");
      button.setAttribute("data-toy-text", choice.textKey);
      button.addEventListener("click", () => options.choose(choice.id));
      const item = element("li", "");
      item.append(button);
      list.append(item);
    });
    body.append(list);
    options.choicesShown?.(list);
  }
  const typing = typewriter(ui, {
    text: ui.localization.t(options.textKey),
    label: TYPEWRITER_LABEL,
    onDone: showChoices,
  });
  line.append(typing.element);

  const confirm = (): boolean => {
    if (choicesShown || typing.done) return false;
    typing.skip();
    return true;
  };
  const onClick = () => void confirm();
  container.addEventListener("click", onClick);
  return {
    line,
    get typing() {
      return !choicesShown && !typing.done;
    },
    confirm,
    dispose() {
      typing.dispose();
      container.removeEventListener("click", onClick);
    },
  };
}

/** The rounded portrait frame: the speaker's initial, with the image over it once there is one. */
function portraitFrame(ui: UiRuntime, options: DialogBoxOptions, speakerName: string): UiElement {
  const document = ui.document!;
  const frame = document.createElement("div");
  frame.setAttribute("class", "toy-dialog__portrait");
  frame.setAttribute("aria-hidden", "true");
  const initial = document.createElement("span");
  initial.setAttribute("class", "toy-dialog__initial");
  // The first letter or digit: a name may open with a quote or a bracket (the Pseudo-locale's ⟦).
  const first = graphemesOf(speakerName.trim(), ui.localization.locale)
    .find((grapheme) => /[\p{L}\p{N}]/u.test(grapheme)) ?? "";
  initial.append(document.createTextNode(first.toLocaleUpperCase(ui.localization.locale)));
  frame.append(initial);
  const url = options.portrait ?? "";
  frame.setAttribute("data-toy-portrait", url === "" ? "initial" : "image");
  if (url !== "") {
    const image = document.createElement("img");
    image.setAttribute("class", "toy-dialog__portrait-image");
    image.setAttribute("alt", "");
    image.setAttribute("src", url);
    frame.append(image);
  }
  return frame;
}
