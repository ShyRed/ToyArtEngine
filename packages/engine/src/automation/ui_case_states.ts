/**
 * The UI states of the QA-23 visual cases (M22 contract §19.1), opened by
 * `__toyart.ui.openScreen(screen)`: each state is fixed, so two captures of it match byte for byte
 * and a baseline stays valid across runs.
 *
 * | `screen`   | What shows                                                                     |
 * | ---------- | ------------------------------------------------------------------------------ |
 * | `title`    | the default main menu (a sample title) over a `still` backdrop                   |
 * | `pause`    | the default pause Screen                                                         |
 * | `settings` | the default settings Screen (first tab)                                          |
 * | `loading`  | the loading screen with its progress frozen at {@link FROZEN_LOADING_FRACTION}, one tip and the Level's display name when the String Table has `level.<tail>` |
 * | `hud`      | a HUD kit v2 sample with fixed values (counter, hearts, bar, timer, objective)   |
 * | `dialogue` | the kit's dialogue box with a scripted line fully revealed and two choices       |
 *
 * The default Screens install once per page with the options the first state needs (each visual
 * case opens a fresh page). The texts of the HUD and dialogue samples are the engine table
 * {@link UI_CASE_STRINGS} (en; the Pseudo-locale `qps` derives from it).
 *
 * Internal module: `automation_ui.ts` loads it through `import()` on the first call.
 *
 * @module
 */

import {
  defineScreen,
  hudBar,
  hudCounter,
  hudHearts,
  hudObjective,
  hudTimer,
  type LoadingProgress,
  type StringTableDocument,
  type UiRuntime,
  uiRuntimeInternal,
} from "@toyart/ui";
import type { BrowserGame, GameBase, HeadlessGame } from "../game.ts";
import { addOptInStrings } from "../opt_in_strings.ts";

// The opt-in entries' modules (`src/screens/`, `src/kit/`) load through import() only (M16
// invariant 2: nothing outside them imports them statically).
type DefaultScreens = import("../screens/default_screens.ts").DefaultScreens;
type DialogueScreenProps = import("../kit/dialogue/dialogue_screen.ts").DialogueScreenProps;

/** The UI states `__toyart.ui.openScreen` opens (the `screen` of a visual case's `ui` object). */
export const UI_CASE_SCREENS = [
  "title",
  "pause",
  "settings",
  "loading",
  "hud",
  "dialogue",
] as const;

/** One of {@link UI_CASE_SCREENS}. */
export type UiCaseScreen = typeof UI_CASE_SCREENS[number];

/** The loading progress the `loading` state freezes at (§19.1). */
export const FROZEN_LOADING_FRACTION = 0.6;

/** The engine table with the sample texts of the `hud` and `dialogue` states. */
export const UI_CASE_STRINGS: StringTableDocument = {
  type: "stringTable",
  formatVersion: 1,
  id: "data.strings-engine-ui-cases-en",
  doc: "Sample texts of the QA-23 visual cases (automation only).",
  locale: "en",
  strings: {
    "automation.uiCase.title": "Clockwork Toy Workshop",
    "automation.uiCase.coins": "{count} of {max} coins",
    "automation.uiCase.stamina": "Stamina",
    "automation.uiCase.time": "Time",
    "automation.uiCase.objective": "Carry the brass key to the music box by the windowsill",
    "automation.uiCase.speaker": "Tilly Tinplate",
    "automation.uiCase.line":
      "The music box only plays when every gear is wound. Will you find the last spring for me before the evening lamp goes out?",
    "automation.uiCase.yes": "I will look under the bookshelf",
    "automation.uiCase.no": "Maybe later",
  },
};

/** The String Table key of a Level's display name: `level.<tail>` of a `level.*` Asset ID. */
export function levelDisplayNameKey(levelId: string | null): string | null {
  if (levelId === null || !levelId.startsWith("level.") || levelId.length <= "level.".length) {
    return null;
  }
  return levelId;
}

/** The frozen loading progress of the `loading` state (`levelNameKey` only when given). */
export function frozenLoadingProgress(levelNameKey: string | null): LoadingProgress {
  return {
    loadedItems: 6,
    totalItems: 10,
    loadedBytes: 600_000,
    totalBytes: 1_000_000,
    fraction: FROZEN_LOADING_FRACTION,
    ...(levelNameKey === null ? {} : { levelNameKey }),
  };
}

/** The installed default Screens of each Game (one install per page). */
const installed = new WeakMap<GameBase, DefaultScreens>();

/** Installs the default Screens once: with the main menu (still backdrop) for `title`. */
async function defaultScreensOf(game: GameBase, screen: UiCaseScreen): Promise<DefaultScreens> {
  let screens = installed.get(game);
  if (screens === undefined) {
    const { installDefaultScreens } = await import("../screens/default_screens.ts");
    screens = installDefaultScreens(game as BrowserGame | HeadlessGame, {
      mainMenu: screen === "title"
        ? { titleKey: "automation.uiCase.title", backdrop: "still" }
        : false,
      pause: screen === "pause",
      roomBrowser: false,
      account: false,
    });
    installed.set(game, screens);
  } else if (screen === "title") {
    screens.open("engine.menu.main");
  }
  return screens;
}

/** Freezes the loading screen at {@link FROZEN_LOADING_FRACTION} with a single tip. */
async function freezeLoading(game: GameBase): Promise<void> {
  const { DEFAULT_LOADING_TIPS, LOADING_TIP_S } = await import("../screens/loading_tips.ts");
  const ui = game.ui;
  addOptInStrings(ui);
  const level = game.world.resource("level");
  const key = levelDisplayNameKey(level.currentId ?? level.current ?? null);
  const progress = frozenLoadingProgress(key !== null && ui.localization.has(key) ? key : null);
  const internal = uiRuntimeInternal(ui);
  internal.setLoadingTips([DEFAULT_LOADING_TIPS[0]], LOADING_TIP_S);
  internal.setLoadingSource(() => progress);
}

/** Mounts the HUD sample with fixed values; each widget carries `data-toy-ui-case="hud"`. */
function mountHudSample(ui: UiRuntime): void {
  const widgets = [
    {
      slot: "top-left",
      widget: hudCounter(ui, {
        key: "automation.uiCase.coins",
        count: () => 42,
        max: () => 50,
        icon: "coins",
      }),
    },
    { slot: "top-right", widget: hudHearts(ui, { value: () => 2.5, max: () => 3 }) },
    {
      slot: "top",
      widget: hudTimer(ui, {
        seconds: () => 125,
        labelKey: "automation.uiCase.time",
        icon: "clock",
      }),
    },
    {
      slot: "bottom-left",
      widget: hudBar(ui, {
        value: () => 0.65,
        labelKey: "automation.uiCase.stamina",
        kind: "success",
        icon: "sparkles",
      }),
    },
    {
      slot: "top-left",
      widget: hudObjective(ui, { key: () => "automation.uiCase.objective", icon: "flag" }),
    },
  ] as const;
  for (const { slot, widget } of widgets) {
    widget.element.setAttribute("data-toy-ui-case", "hud");
    ui.mount(slot, widget.element);
  }
}

/** Pushes the kit's dialogue Screen; a click on the box at mount reveals the whole line. */
async function openRevealedDialogue(ui: UiRuntime): Promise<void> {
  const { DIALOGUE_SCREEN } = await import("../kit/dialogue/dialogue_screen.ts");
  addOptInStrings(ui);
  const revealed = defineScreen<DialogueScreenProps>({
    ...DIALOGUE_SCREEN,
    mount(host) {
      const view = DIALOGUE_SCREEN.mount(host);
      (host.element as { click?: () => void }).click?.();
      return view;
    },
  });
  ui.screens.push(revealed, {
    speakerKey: "automation.uiCase.speaker",
    textKey: "automation.uiCase.line",
    portrait: "",
    speakerColor: "accent",
    choices: [
      { id: "yes", textKey: "automation.uiCase.yes", next: null },
      { id: "no", textKey: "automation.uiCase.no", next: null },
    ],
    choose: () => {},
    close: () => {},
  });
}

/** Opens one QA-23 UI state on `game` (see the module doc). */
export async function openUiCaseScreen(game: GameBase, screen: UiCaseScreen): Promise<void> {
  const ui = game.ui;
  ui.localization.addEngineTable(UI_CASE_STRINGS);
  switch (screen) {
    case "title":
      await defaultScreensOf(game, screen);
      return;
    case "pause":
      (await defaultScreensOf(game, screen)).open("engine.menu.pause");
      return;
    case "settings":
      (await defaultScreensOf(game, screen)).open("engine.menu.settings");
      return;
    case "loading":
      await freezeLoading(game);
      return;
    case "hud":
      mountHudSample(ui);
      return;
    case "dialogue":
      await openRevealedDialogue(ui);
      return;
  }
}
