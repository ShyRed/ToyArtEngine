/**
 * The M05 UI exit criteria in the browser (contract §19.2, §19.4; shard `ui`): the sandbox
 * automation build on the platformer course with the sandbox UI Plugin, one fresh browser context
 * per step (so Local Settings start empty). `ui_devices.e2e.ts` holds the Glyph timing, safe-area
 * and dev-tool steps.
 *
 * 1. Mutation count (exit 1): with `coinStress on` the gear counter changes every Tick, yet its
 *    text node is written at most once per Frame, and `boundWrites("sandbox.gears")` equals the
 *    MutationObserver records.
 * 2. Pause (exit 2): gamepad Start opens it; then keyboard only: Escape opens it, ArrowDown and
 *    ArrowUp walk every item (both Choice Steppers change and restore with ArrowRight/ArrowLeft),
 *    ArrowRight on a button does nothing, Enter opens Controls, Escape returns, Enter on Resume
 *    closes. No mouse.
 * 7. axe (exit 7): no violation on the pause menu in Diorama and in Storybook, and no undecided
 *    `color-contrast` check.
 * 3. Rebinding (exit 3): the Preact Controls chunk loads only when Controls opens; K captured for
 *    `jump` survives a reload; E shows a conflict naming Interact, and Cancel keeps the Bindings and
 *    returns focus to the cell.
 * 5. Locale (exit 5): German re-renders the open pause menu and the gear counter within 2 Frames;
 *    pinning the Storybook UI Theme changes `--toy-color-primary`.
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { describeAxeResults, PAUSE_MENU_AXE_TAGS, runAxe } from "./axe.ts";
import { installGamepadStub, PAD_BUTTON } from "./gamepad_stub.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import {
  bindings,
  focusedKey,
  frames,
  MODAL_SLOT,
  openUiPage,
  runCommand,
  tap,
  themeVariable,
  uiState,
  waitForScreens,
} from "./ui_page.ts";

/** Frames the mutation-count step samples. */
const SAMPLE_FRAMES = 120;

const JUMP_CELL = "#rebind-jump-keyboardMouse";

Deno.test({
  name: "M05 UI exit criteria 1, 2, 7, 3 and 5 in the sandbox",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const browser = await launchSwiftShader();
    try {
      await t.step("exit 1: the gear counter writes its text at most once per Frame", async () => {
        const { page, consoleErrors, close } = await openUiPage(browser);
        try {
          assertEquals((await runCommand(page, "coinStress on")).ok, true);
          await frames(page, 5);
          const result = await page.evaluate(
            (count) =>
              new Promise<{ records: number; frames: number; writes: number }>((resolve) => {
                // deno-lint-ignore no-window
                const toyart = window.__toyart!;
                const value = document.querySelector('[data-toy-hud="gears"] .toy-counter__value')!;
                let records = 0;
                const observer = new MutationObserver((list) => (records += list.length));
                observer.observe(value, { characterData: true, childList: true, subtree: true });
                const startFrame = toyart.state().frame;
                const startWrites = toyart.boundWrites("sandbox.gears");
                let left = count;
                const next = (): void => {
                  if (--left > 0) {
                    requestAnimationFrame(next);
                    return;
                  }
                  records += observer.takeRecords().length;
                  observer.disconnect();
                  resolve({
                    records,
                    frames: toyart.state().frame - startFrame,
                    writes: toyart.boundWrites("sandbox.gears") - startWrites,
                  });
                };
                requestAnimationFrame(next);
              }),
            SAMPLE_FRAMES,
          );
          await runCommand(page, "coinStress off");
          assert(result.records <= result.frames, JSON.stringify(result));
          assert(result.records >= 60, `the counter really updates: ${JSON.stringify(result)}`);
          assertEquals(result.writes, result.records, JSON.stringify(result));
          assertEquals(consoleErrors, []);
        } finally {
          await close();
        }
      });

      await t.step(
        "exit 2: Start and Escape open pause; keyboard-only walk of every item",
        async () => {
          const { page, consoleErrors, close } = await openUiPage(browser, {
            beforeGoto: (page) => installGamepadStub(page),
          });
          try {
            // deno-lint-ignore no-window
            await page.evaluate((i) => window.__pad!.press(i), PAD_BUTTON.start);
            await frames(page, 2);
            // deno-lint-ignore no-window
            await page.evaluate((i) => window.__pad!.release(i), PAD_BUTTON.start);
            await waitForScreens(page, ["pause"]);
            assertEquals((await uiState(page)).contexts, ["gameplay", "menu"]);
            // deno-lint-ignore no-window
            await page.evaluate(() => window.__toyart!.popScreen());
            await waitForScreens(page, []);

            // Keyboard only from here: no page.click, no page.mouse.
            await tap(page, "Escape");
            await waitForScreens(page, ["pause"]);
            assertEquals(await focusedKey(page), "menu.resume");
            await tap(page, "ArrowRight");
            assertEquals(
              await focusedKey(page),
              "menu.resume",
              "ArrowRight on a button does nothing",
            );
            const walked: (string | null)[] = [];
            const stepperTexts: string[] = [];
            for (const key of Array<string>(6).fill("ArrowDown")) {
              await tap(page, key);
              const state = await uiState(page);
              walked.push(state.focused?.key ?? null);
              if (state.focused?.role === "slider") {
                const before = state.focused.text;
                await tap(page, "ArrowRight");
                const changed = (await uiState(page)).focused?.text ?? "";
                await tap(page, "ArrowLeft");
                const restored = (await uiState(page)).focused?.text ?? "";
                stepperTexts.push(`${before} > ${changed} > ${restored}`);
                assertNotEquals(changed, before, "ArrowRight changes the stepper");
                assertEquals(restored, before, "ArrowLeft restores it");
              }
            }
            assertEquals(walked, [
              "menu.controls",
              "menu.language",
              "menu.theme",
              "sandbox.account.title",
              "menu.restart",
              "menu.resume",
            ]);
            assertEquals(stepperTexts.length, 2, stepperTexts.join(" | "));
            const walkedUp: (string | null)[] = [];
            for (let i = 0; i < 6; i++) {
              await tap(page, "ArrowUp");
              walkedUp.push(await focusedKey(page));
            }
            assertEquals(walkedUp, [
              "menu.restart",
              "sandbox.account.title",
              "menu.theme",
              "menu.language",
              "menu.controls",
              "menu.resume",
            ]);
            await tap(page, "ArrowDown");
            await tap(page, "Enter");
            await waitForScreens(page, ["pause", "controls"]);
            await tap(page, "ArrowDown");
            assertEquals((await uiState(page)).focused?.screen, "controls");
            await tap(page, "Escape");
            await waitForScreens(page, ["pause"]);
            assertEquals(await focusedKey(page), "menu.controls", "focus returns to Controls");
            await tap(page, "ArrowUp");
            await tap(page, "Enter");
            await waitForScreens(page, []);
            assertEquals((await uiState(page)).contexts, ["gameplay"]);
            assertEquals(consoleErrors, []);
          } finally {
            await close();
          }
        },
      );

      await t.step(
        "exit 7: axe finds nothing on the pause menu in Diorama and Storybook",
        async () => {
          const { page, consoleErrors, close } = await openUiPage(browser);
          try {
            for (const style of ["diorama", "storybook"]) {
              assertEquals((await runCommand(page, `setStyle ${style}`)).ok, true);
              await frames(page, 4);
              await tap(page, "Escape");
              await waitForScreens(page, ["pause"]);
              await frames(page, 20); // the enter transition is over
              const report = await runAxe(page, { include: MODAL_SLOT, tags: PAUSE_MENU_AXE_TAGS });
              assertEquals(
                report.violations,
                [],
                `${style}: ${describeAxeResults(report.violations)}`,
              );
              // Every contrast check is decided, except keycap labels drawn as SVG <text> inside
              // <toy-glyph> over the keycap's own SVG background, which axe cannot measure (any
              // SVG in the stack is an "image node" or an overlap to axe). Their colours are the
              // UI Theme's text on panel (fill currentColor over --toy-glyph-bg = panel), held
              // to 4.5:1 by glyph_templates_test.ts and theme_variables_test.ts (§19.2 note).
              const contrast = report.incomplete.filter((result) => result.id === "color-contrast")
                .map((result) => ({
                  ...result,
                  nodes: result.nodes.filter((node) => !node.glyphText),
                }))
                .filter((result) => result.nodes.length > 0);
              assertEquals(
                contrast,
                [],
                `${style}: contrast undecided: ${describeAxeResults(contrast)}`,
              );
              await tap(page, "Escape");
              await waitForScreens(page, []);
            }
            assertEquals(consoleErrors, []);
          } finally {
            await close();
          }
        },
      );

      await t.step(
        "exit 3: the Controls chunk loads on demand; K for jump persists; E conflicts",
        async () => {
          const { page, consoleErrors, close } = await openUiPage(browser);
          try {
            const chunkRequests: string[] = [];
            page.on("request", (request) => {
              if (request.url().includes("rebinding_screen")) chunkRequests.push(request.url());
            });
            await tap(page, "Escape");
            await waitForScreens(page, ["pause"]);
            assertEquals(chunkRequests, [], "nothing requested before Controls opens");
            await tap(page, "ArrowDown");
            await tap(page, "Enter");
            await waitForScreens(page, ["pause", "controls"]);
            assertEquals(chunkRequests.length, 1, chunkRequests.join(", "));
            assertEquals((await uiState(page)).focused?.id, JUMP_CELL.slice(1));

            await tap(page, "Enter"); // capture starts and pushes "blocked"
            // deno-lint-ignore no-window
            await page.waitForFunction(() => window.__toyart!.ui().contexts.at(-1) === "blocked");
            assert((await page.locator(JUMP_CELL).textContent())!.includes("Press a key"));
            await tap(page, "KeyK");
            await page.waitForFunction(
              // deno-lint-ignore no-window
              () => window.__toyart!.bindings().jump[0] === "KeyK",
            );
            await frames(page, 3);
            const label = await page.locator(JUMP_CELL).getAttribute("aria-label");
            assertEquals(label, "Jump, keyboard: K", "the Preact cell re-rendered");

            await page.reload();
            // deno-lint-ignore no-window
            await page.waitForFunction(() => window.__toyart?.state().ready === true);
            assertEquals((await bindings(page)).jump[0], "KeyK", "persisted across the reload");
            // deno-lint-ignore no-window
            assertEquals((await page.evaluate(() => window.__toyart!.glyph("jump"))).label, "K");

            await tap(page, "Escape");
            await waitForScreens(page, ["pause"]);
            await tap(page, "ArrowDown");
            await tap(page, "Enter");
            await waitForScreens(page, ["pause", "controls"]);
            const before = await bindings(page);
            await tap(page, "Enter");
            await frames(page, 2);
            await tap(page, "KeyE");
            const conflict = page.locator(".toy-conflict");
            await conflict.waitFor({ state: "visible" });
            assert((await conflict.textContent())!.includes("Interact"));
            assertEquals((await uiState(page)).focused?.text, "Cancel");
            await tap(page, "Enter");
            await conflict.waitFor({ state: "detached" });
            assertEquals(await bindings(page), before, "Cancel changes nothing");
            assertEquals((await uiState(page)).focused?.id, JUMP_CELL.slice(1));

            // Back while the conflict shows cancels it and keeps the Controls Screen open.
            await tap(page, "Enter");
            await frames(page, 2);
            await tap(page, "KeyE");
            await conflict.waitFor({ state: "visible" });
            await tap(page, "Escape");
            await conflict.waitFor({ state: "detached" });
            await waitForScreens(page, ["pause", "controls"]);
            assertEquals(await bindings(page), before, "Back changes nothing");

            // Keyboard only: ArrowLeft from Cancel reaches Swap, Enter swaps.
            await tap(page, "Enter");
            await frames(page, 2);
            await tap(page, "KeyE");
            await conflict.waitFor({ state: "visible" });
            assertEquals((await uiState(page)).focused?.text, "Cancel");
            await tap(page, "ArrowLeft");
            assertEquals((await uiState(page)).focused?.text, "Swap");
            await tap(page, "Enter");
            await conflict.waitFor({ state: "detached" });
            // deno-lint-ignore no-window
            await page.waitForFunction(() => window.__toyart!.bindings().jump[0] === "KeyE");
            assertEquals((await bindings(page)).interact[0], "KeyK", "interact took jump's K");
            assertEquals(consoleErrors, []);
          } finally {
            await close();
          }
        },
      );

      await t.step(
        "exit 5: German re-renders the open menu within 2 Frames; Storybook re-themes",
        async () => {
          const { page, consoleErrors, close } = await openUiPage(browser);
          try {
            await tap(page, "Escape");
            await waitForScreens(page, ["pause"]);
            const texts = await page.evaluate(async () => {
              // deno-lint-ignore no-window
              window.__toyart!.setLocale("de");
              for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
              const text = (selector: string) => document.querySelector(selector)!.textContent;
              return {
                resume: text('[data-toy-text="menu.resume"]'),
                gears: text('[data-toy-hud="gears"] .toy-counter__value'),
              };
            });
            assertEquals(texts.resume, "Weiter");
            assert(
              /^\d+ Zahnr(ad|äder)$/.test(texts.gears ?? ""),
              `German counter: ${texts.gears}`,
            );
            const primary = await themeVariable(page, "--toy-color-primary");
            // deno-lint-ignore no-window
            await page.evaluate(() => window.__toyart!.updateSettings({ theme: "storybook" }));
            await frames(page, 3);
            assertEquals((await uiState(page)).theme, "storybook");
            assertNotEquals(await themeVariable(page, "--toy-color-primary"), primary);
            assertEquals(consoleErrors, []);
          } finally {
            await close();
          }
        },
      );
    } finally {
      await browser.close();
    }
  },
});
