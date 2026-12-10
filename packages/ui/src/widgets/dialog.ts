/**
 * Dialogs (UI-06, M05 contract §12.1): `ui.dialog` pushes the built-in Screen "uiDialog" (context
 * `menu`, modal, no Tick Hold) with a title, an optional body and 1–3 action buttons in a
 * horizontal focus group, and resolves with the chosen action id once the Screen has closed (one
 * Frame after the choice under `step`). The first action whose kind is not "danger" is focused and
 * is the default cancel, returned on `menuBack` or when the Screen is popped. `ui.confirm` is a
 * No/Yes dialog: No is focused and is the cancel. This part also composes the speech bubbles.
 *
 * @module
 */

import type { Entity, ValidationProblem } from "@toyart/core";
import type { UiFramePart } from "../bindings/flush.ts";
import type { UiElement } from "../dom/ui_dom.ts";
import type { MessageArgs } from "../localization/message_format.ts";
import { defineScreen, type ScreenHost } from "../screens/define_screen.ts";
import { screensInternal } from "../screens/screens_internal.ts";
import { uiErrors } from "../ui_errors.ts";
import type { UiPartDeps } from "../ui_runtime.ts";
import { createLazySpeechBubbles } from "./lazy_speech.ts";
import type { SpeechHandle, SpeechOptions } from "./speech.ts";

/** One button of a dialog. */
export interface DialogAction {
  /** What the dialog resolves with when this button is chosen. */
  readonly id: string;
  /** String Table key of the button text. Exactly one of `labelKey` and `label` (TAE9405). */
  readonly labelKey?: string;
  /** Literal button text. Exactly one of `labelKey` and `label` (TAE9405). */
  readonly label?: string;
  /** Button style. Default "secondary"; "danger" is never focused first nor the default cancel. */
  readonly kind?: "primary" | "secondary" | "danger";
}

/** Options of ui.dialog. */
export interface DialogOptions {
  /** String Table key of the title (the accessible name). At most one of `titleKey` and `title` (TAE9405). */
  readonly titleKey?: string;
  /** Literal title. At most one of `titleKey` and `title` (TAE9405). */
  readonly title?: string;
  /** String Table key of the body (the dialog's description). At most one of `bodyKey` and `body` (TAE9405). */
  readonly bodyKey?: string;
  /** Literal body text. At most one of `bodyKey` and `body` (TAE9405). */
  readonly body?: string;
  /** Arguments of the `titleKey`, `bodyKey` and `labelKey` messages. */
  readonly args?: MessageArgs;
  /** 1–3 actions (TAE9405 otherwise). The first action whose kind is not "danger" is focused. */
  readonly actions: readonly DialogAction[];
  /**
   * Id returned on menuBack. Default: the first action whose kind is not "danger". TAE9405 when
   * every action is "danger" and no cancelId is given.
   */
  readonly cancelId?: string;
}

/** The dialogs part: `ui.dialog`, `ui.confirm`, `ui.speech`. */
export interface UiDialogsPart extends UiFramePart {
  /** Pushes the built-in Screen "uiDialog" (context menu, modal, holdTicks false); resolves with the chosen action id. */
  dialog(options: DialogOptions): Promise<string>;
  /** Yes/No dialog (engine.dialog.yes / engine.dialog.no); resolves true for yes; No is focused and is the cancel. */
  confirm(options: Omit<DialogOptions, "actions" | "cancelId">): Promise<boolean>;
  /** Shows a speech bubble over `entity` (§7.3). */
  speech(entity: Entity, options: SpeechOptions): SpeechHandle;
}

/** What the "uiDialog" Screen receives. */
interface DialogProps {
  readonly options: DialogOptions;
  readonly cancelId: string;
}

/** Problems of the options, and the id menuBack returns. */
function validate(options: DialogOptions): { problems: ValidationProblem[]; cancelId: string } {
  const problems: ValidationProblem[] = [];
  const actions = options.actions ?? [];
  if (actions.length < 1 || actions.length > 3) {
    problems.push({ path: "actions", message: `1 to 3 actions (got ${actions.length})` });
  }
  actions.forEach((action, index) => {
    if ((action.label === undefined) === (action.labelKey === undefined)) {
      problems.push({ path: `actions[${index}]`, message: "exactly one of label and labelKey" });
    }
  });
  if (options.title !== undefined && options.titleKey !== undefined) {
    problems.push({ path: "title", message: "at most one of title and titleKey" });
  }
  if (options.body !== undefined && options.bodyKey !== undefined) {
    problems.push({ path: "body", message: "at most one of body and bodyKey" });
  }
  const fallback = actions.find((action) => action.kind !== "danger")?.id;
  const cancelId = options.cancelId ?? fallback;
  if (cancelId === undefined && actions.length > 0) {
    problems.push({ path: "cancelId", message: "every action is danger: give a cancelId" });
  } else if (cancelId !== undefined && !actions.some((action) => action.id === cancelId)) {
    problems.push({ path: "cancelId", message: `"${cancelId}" is not an action id` });
  }
  return { problems, cancelId: cancelId ?? "" };
}

/** Fills `element` with a literal text, or a String Table key (with arguments: a message writer). */
function fillText(
  host: ScreenHost<DialogProps>,
  element: UiElement,
  text: string | undefined,
  key: string | undefined,
): void {
  const args = host.props.options.args;
  if (text !== undefined) {
    element.append(text);
  } else if (key !== undefined && args === undefined) {
    element.setAttribute("data-toy-text", key);
  } else if (key !== undefined) {
    const selectors = Object.fromEntries(
      Object.entries(args!).map(([name, value]) => [name, () => value]),
    );
    host.ui.message(element, key, selectors);
  }
}

/** The built-in dialog Screen. */
const dialogScreen = defineScreen<DialogProps>({
  name: "uiDialog",
  doc: "The engine dialog of ui.dialog and ui.confirm: a title, a body and 1–3 action buttons.",
  context: "menu",
  holdTicks: false,
  modal: true,
  mount(host) {
    const document = host.ui.document!;
    const { options, cancelId } = host.props;
    host.element.classList.add("toy-dialog");
    const title = document.createElement("h2");
    title.setAttribute("class", "toy-heading");
    title.setAttribute("data-toy-screen-title", "");
    fillText(host, title, options.title, options.titleKey);
    host.element.append(title);
    if (options.body !== undefined || options.bodyKey !== undefined) {
      const body = document.createElement("p");
      body.setAttribute("class", "toy-text");
      // The body is the dialog's description: read with its name when focus lands on an action.
      body.id = screensInternal(host.ui.screens).nextId("toy-dialog-body");
      host.element.setAttribute("aria-describedby", body.id);
      fillText(host, body, options.body, options.bodyKey);
      host.element.append(body);
    }
    const list = document.createElement("ul");
    list.setAttribute("class", "toy-list toy-dialog__actions");
    list.setAttribute("role", "list");
    const focused = options.actions.findIndex((action) => action.kind !== "danger");
    options.actions.forEach((action, index) => {
      const button = document.createElement("button");
      button.setAttribute("type", "button");
      button.setAttribute("class", `toy-button toy-button--${action.kind ?? "secondary"}`);
      button.setAttribute("data-toy-action", action.id);
      // The group starts at the item whose tabindex attribute is "0" (focus_group.ts).
      button.setAttribute("tabindex", index === Math.max(0, focused) ? "0" : "-1");
      fillText(host, button, action.label, action.labelKey);
      button.addEventListener("click", () => host.close(action.id));
      const item = document.createElement("li");
      item.append(button);
      list.append(item);
    });
    host.element.append(list);
    host.focusGroup(list, { orientation: "horizontal" });
    return {
      onBack() {
        host.close(cancelId);
        return true;
      },
    };
  },
});

/** Creates the dialogs part of one runtime. */
export function createDialogs(deps: UiPartDeps): UiDialogsPart {
  const bubbles = createLazySpeechBubbles(deps);
  const guard = (operation: string) => {
    const phase = deps.world.phase;
    if (phase === "preTick" || phase === "tick" || phase === "postTick") {
      throw uiErrors.screenChangeInsideTick({ operation, phase });
    }
  };
  const dialog = (options: DialogOptions): Promise<string> => {
    guard("ui.dialog()");
    const { problems, cancelId } = validate(options);
    if (problems.length > 0) throw uiErrors.invalidUiArguments({ site: "ui.dialog" }, problems);
    const handle = deps.ui.screens.push(dialogScreen, { options, cancelId });
    return handle.closed.then((result) => (typeof result === "string" ? result : cancelId));
  };
  return {
    dialog,
    confirm(options) {
      guard("ui.confirm()");
      return dialog({
        ...options,
        actions: [
          { id: "no", labelKey: "engine.dialog.no", kind: "secondary" },
          { id: "yes", labelKey: "engine.dialog.yes", kind: "primary" },
        ],
        cancelId: "no",
      }).then((chosen) => chosen === "yes");
    },
    speech: (entity, options) => bubbles.show(entity, options),
    evaluate: (frame) => bubbles.evaluate(frame),
    write: () => bubbles.write(),
    dispose: () => bubbles.dispose(),
  };
}
