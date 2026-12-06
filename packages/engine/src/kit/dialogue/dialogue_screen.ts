/**
 * The Screen `engine.kit.dialogue` (M16 contract §13.2): the current line (speaker and text keys)
 * and the open choices as buttons in the `bottom` slot. Its Menu Owner is the dialogue's Local
 * Player; it never holds Ticks. Choosing a button calls the session's `choose`; Back closes the
 * dialogue. Every text is a String Table key.
 *
 * @module
 */

import { defineScreen, type ScreenDefinition, type UiElement } from "@toyart/ui";
import type { DialogueChoice } from "./dialogue_format.ts";

/** What the dialogue Screen receives. */
export interface DialogueScreenProps {
  /** String Table key of the speaker's name, if the node names one. */
  readonly speakerKey?: string;
  /** String Table key of the line. */
  readonly textKey: string;
  /** The choices whose conditions pass, in document order. */
  readonly choices: readonly DialogueChoice[];
  /** Called with the chosen choice id. */
  choose(choiceId: string): void;
  /** Called when the Player backs out (the dialogue closes). */
  close(): void;
}

/** The Screen `engine.kit.dialogue`. */
export const DIALOGUE_SCREEN: ScreenDefinition<DialogueScreenProps> = defineScreen<
  DialogueScreenProps
>({
  name: "engine.kit.dialogue",
  doc: "The kit's dialogue choices (M16 §13.2): the line and one button per open choice.",
  slot: "bottom",
  holdTicks: false,
  modal: false,
  labelKey: "engine.kit.dialogue",
  mount(host) {
    const document = host.ui.document;
    if (document === null) return;
    const element = (tag: string, className: string): UiElement => {
      const created = document.createElement(tag);
      created.setAttribute("class", className);
      return created;
    };
    host.element.classList.add("toy-dialog");
    if (host.props.speakerKey !== undefined) {
      const speaker = element("h2", "toy-heading");
      speaker.setAttribute("data-toy-screen-title", "");
      speaker.setAttribute("data-toy-text", host.props.speakerKey);
      host.element.append(speaker);
    }
    const line = element("p", "toy-text");
    line.setAttribute("data-toy-text", host.props.textKey);
    host.element.append(line);
    const list = element("ul", "toy-list toy-dialog__actions");
    list.setAttribute("role", "list");
    host.props.choices.forEach((choice, index) => {
      const button = element("button", "toy-button toy-button--secondary");
      button.setAttribute("type", "button");
      button.setAttribute("data-toy-action", choice.id);
      button.setAttribute("tabindex", index === 0 ? "0" : "-1");
      button.setAttribute("data-toy-text", choice.textKey);
      button.addEventListener("click", () => host.props.choose(choice.id));
      const item = element("li", "");
      item.append(button);
      list.append(item);
    });
    host.element.append(list);
    host.focusGroup(list, { orientation: "vertical" });
    return {
      onBack() {
        host.props.close();
        return true;
      },
    };
  },
});
