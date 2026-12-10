/**
 * The Screen `engine.kit.dialogue` (M16 contract §13.2; dialogue box v2 in M22 §15.1): the current
 * line and the open choices in the `bottom` slot, built by `dialogBox` of `@toyart/ui` (portrait
 * frame, speaker plate, typewriter line, then the choices). Its Menu Owner is the dialogue's Local
 * Player; it never holds Ticks.
 *
 * While the line types, the line is the focused item: `menuConfirm` (or a tap in the box) shows the
 * whole line, after which the choices appear and the first one takes focus. Choosing a button
 * calls the session's `choose`; Back closes the dialogue. Every text is a String Table key.
 *
 * @module
 */

import { defineScreen, dialogBox, type ScreenDefinition } from "@toyart/ui";
import type { DialogueChoice } from "./dialogue_format.ts";

/** What the dialogue Screen receives. */
export interface DialogueScreenProps {
  /** String Table key of the speaker's name, if the node names one. */
  readonly speakerKey?: string;
  /** String Table key of the line. */
  readonly textKey: string;
  /** The choices whose conditions pass, in document order. */
  readonly choices: readonly DialogueChoice[];
  /**
   * Since M22 (§15.1): the speaker's portrait image URL. Absent: no portrait frame; `""`: the frame
   * shows the speaker's initial (the portrait is still rendering).
   */
  readonly portrait?: string;
  /** Since M22 (§15.1): a semantic colour token for the speaker (`"accent"`, `"--toy-color-…"`). */
  readonly speakerColor?: string;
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
  doc:
    "The kit's dialogue box (M16 §13.2, M22 §15.1): portrait, speaker plate, the typing line, then one button per open choice.",
  slot: "bottom",
  holdTicks: false,
  modal: false,
  labelKey: "engine.kit.dialogue",
  mount(host) {
    if (host.ui.document === null) return;
    const props = host.props;
    // The line is the only item while it types; the choices replace it as the focus group.
    const lineGroup = host.focusGroup(host.element, { selector: ".toy-dialog__line" });
    const box = dialogBox(host.ui, host.element, {
      ...(props.speakerKey === undefined ? {} : { speakerKey: props.speakerKey }),
      ...(props.portrait === undefined ? {} : { portrait: props.portrait }),
      ...(props.speakerColor === undefined ? {} : { speakerColor: props.speakerColor }),
      textKey: props.textKey,
      choices: props.choices,
      choose: (id) => props.choose(id),
      choicesShown(list) {
        lineGroup.dispose();
        host.focusGroup(list, { orientation: "vertical" }).focusFirst();
      },
    });
    if (box.typing) lineGroup.focusFirst();
    return {
      onBack() {
        props.close();
        return true;
      },
      dispose() {
        box.dispose();
      },
    };
  },
});
