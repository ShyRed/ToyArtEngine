/**
 * The device-facing M05 UI steps in the browser (contract §19.2, §19.4; shard `ui`, the second file
 * of `ui.e2e.ts`'s step list):
 *
 * 4. Glyph timing (exit 4): a `<toy-glyph action="jump">` shows the keyboard Glyph after a key
 *    press and switches to the gamepad Glyph at most one Frame after a pad press.
 * 6. Safe areas and touch targets (exit 6): 360 × 640 portrait with CDP insets top 47 / bottom 34
 *    and 640 × 360 landscape with left/right 59: slots inside the insets and the viewport, touch
 *    controls inside the insets and clear of HUD content, every target of the HUD and the pause
 *    menu at least 44 px, the touch menu button (which hides the M05 pause button) opens the menu,
 *    and German overflows nothing.
 * 7. Dev tools (DEV-13, DEV-20): Backquote, `spawn prefab.gear 0 1 0` adds the Prefab's
 *    entities; F2, then the time scale slider, the wireframe toggle and Space on the physics-debug
 *    checkbox.
 *
 * Numbers are the §19.4 steps; test step names lead with the exit criterion they prove.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { installGamepadStub, PAD_BUTTON } from "./gamepad_stub.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import { frames, openUiPage, tap, waitForScreens } from "./ui_page.ts";

/** The gear Prefab's entity count (what `spawn prefab.gear` adds). */
const GEAR_PREFAB_ENTITIES = (JSON.parse(
  await Deno.readTextFile(new URL("../content/prefabs/gear.prefab.json", import.meta.url)),
) as { entities: unknown[] }).entities.length;

/** The smallest allowed target size (I12; the token is 48 px). */
const MIN_TARGET_PX = 44;

/** Rectangles of what exit 6 measures, read in the page. */
interface LayoutReport {
  readonly viewport: { readonly width: number; readonly height: number };
  readonly slots: Record<string, { left: number; top: number; right: number; bottom: number }>;
  readonly touch: { left: number; top: number; right: number; bottom: number }[];
  readonly content: { left: number; top: number; right: number; bottom: number }[];
}

/** Slot, touch-control and HUD-content rectangles. */
function layoutReport(page: Page): Promise<LayoutReport> {
  return page.evaluate(() => {
    const box = (element: Element) => {
      const r = element.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };
    const visible = (element: Element) => {
      const r = element.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const slots: LayoutReport["slots"] = {};
    for (const slot of document.querySelectorAll("[data-toy-slot]")) {
      slots[slot.getAttribute("data-toy-slot")!] = box(slot);
    }
    const touch = [...document.querySelectorAll(
      "[data-toyart-touch-stick], [data-toyart-touch-button]",
    )].filter(visible).map(box);
    const content = [...document.querySelectorAll("[data-toy-layer='hud'] [data-toy-slot] > *")]
      .filter(visible).map(box);
    return { viewport: { width: innerWidth, height: innerHeight }, slots, touch, content };
  });
}

/** Asserts exit 6's geometry for the given insets. */
function assertInsideInsets(
  report: LayoutReport,
  insets: { top: number; right: number; bottom: number; left: number },
): void {
  const { width, height } = report.viewport;
  for (const [name, r] of Object.entries(report.slots)) {
    const inside = r.left >= -0.5 && r.top >= -0.5 && r.right <= width + 0.5 &&
      r.bottom <= height + 0.5;
    assert(inside, `slot ${name} overflows the viewport: ${JSON.stringify(r)}`);
  }
  assert(report.slots["top-left"].top >= insets.top, JSON.stringify(report.slots["top-left"]));
  assert(report.slots["top-left"].left >= insets.left, JSON.stringify(report.slots["top-left"]));
  assert(report.slots.bottom.bottom <= height - insets.bottom, JSON.stringify(report.slots.bottom));
  assert(report.slots["top-right"].right <= width - insets.right);
  assert(report.touch.length >= 2, "the touch stick and buttons are shown");
  for (const r of report.touch) {
    const inside = r.left >= insets.left && r.right <= width - insets.right &&
      r.top >= insets.top && r.bottom <= height - insets.bottom;
    assert(inside, `touch control outside the insets: ${JSON.stringify(r)}`);
    for (const c of report.content) {
      const overlaps = r.left < c.right && c.left < r.right && r.top < c.bottom && c.top < r.bottom;
      assert(!overlaps, `touch control ${JSON.stringify(r)} covers HUD ${JSON.stringify(c)}`);
    }
  }
}

/** Targets in the hud, modal and toast layers smaller than {@link MIN_TARGET_PX}. */
function smallTargets(page: Page, min: number): Promise<string[]> {
  return page.evaluate((limit) => {
    const selector = ["hud", "modal", "toast"].map((layer) =>
      ["button", "[role=button]", "[role=slider]", "a[href]", "input", "select"]
        .map((target) => `[data-toy-layer='${layer}'] ${target}`).join(", ")
    ).join(", ");
    return [...document.querySelectorAll(selector)].flatMap((element) => {
      const r = element.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return []; // not rendered (hidden hint, other device)
      return Math.min(r.width, r.height) + 0.01 >= limit
        ? []
        : [`${element.outerHTML.slice(0, 80)}: ${r.width}×${r.height}`];
    });
  }, min);
}

/**
 * Elements of the pause Screen and the HUD whose content is wider than their box. One pixel is
 * allowed: `scrollWidth` and `clientWidth` are rounded separately, so content that ends a
 * fraction of a pixel inside its box can still read one pixel wider.
 */
function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll(
      "[data-toy-screen='pause'], [data-toy-screen='pause'] *, [data-toy-layer='hud'] *",
    )].flatMap((element) =>
      element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1
        ? [
          `${element.tagName} ${element.className}: ${element.scrollWidth} > ${element.clientWidth}`,
        ]
        : []
    )
  );
}

Deno.test({
  name: "M05 UI exit criteria 4 and 6, the dev console and the Dev Tools Panel",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const browser = await launchSwiftShader();
    try {
      await t.step("exit 4: the jump Glyph switches to the gamepad within one Frame", async () => {
        const { page, consoleErrors, close } = await openUiPage(browser, {
          beforeGoto: (page) => installGamepadStub(page),
        });
        try {
          await page.evaluate(() => {
            const glyph = document.createElement("toy-glyph");
            glyph.id = "probe-glyph";
            glyph.setAttribute("action", "jump");
            const game = (globalThis as unknown as {
              game: { ui: { mount(slot: string, node: Node): void } };
            }).game;
            game.ui.mount("bottom", glyph);
          });
          await tap(page, "KeyD");
          await page.waitForFunction(() =>
            document.querySelector("#probe-glyph")?.getAttribute("data-device") === "keyboardMouse"
          );
          const timing = await page.evaluate(
            (button) =>
              new Promise<{ injected: number; written: number }>((resolve) => {
                const glyph = document.querySelector("#probe-glyph")!;
                // deno-lint-ignore no-window
                const toyart = window.__toyart!;
                let injected = -1;
                const observer = new MutationObserver(() => {
                  if (glyph.getAttribute("data-device") !== "gamepad") return;
                  observer.disconnect();
                  resolve({ injected, written: toyart.state().frame });
                });
                observer.observe(glyph, { attributes: true });
                requestAnimationFrame(() => {
                  injected = toyart.state().frame;
                  // deno-lint-ignore no-window
                  window.__pad!.press(button);
                });
              }),
            PAD_BUTTON.south,
          );
          assert(timing.written - timing.injected <= 1, JSON.stringify(timing));
          const control = await page.locator("#probe-glyph").getAttribute("data-control");
          assertEquals(control, "Gamepad.South");
          assertEquals(consoleErrors, []);
        } finally {
          await close();
        }
      });

      const layouts = [
        {
          name: "portrait",
          width: 360,
          height: 640,
          insets: { top: 47, right: 0, bottom: 34, left: 0 },
        },
        {
          name: "landscape",
          width: 640,
          height: 360,
          insets: { top: 0, right: 59, bottom: 0, left: 59 },
        },
      ];
      for (const layout of layouts) {
        await t.step(`exit 6: ${layout.name} safe areas, 44 px targets, German fits`, async () => {
          const { page, consoleErrors, close } = await openUiPage(browser, {
            context: {
              viewport: { width: layout.width, height: layout.height },
              isMobile: true,
              hasTouch: true,
            },
            beforeGoto: async (page, context) => {
              const cdp = await context.newCDPSession(page);
              await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: layout.insets });
            },
          });
          try {
            await frames(page, 5);
            assertInsideInsets(await layoutReport(page), layout.insets);
            // The layout's menu button (Touch.Menu, bound to pause) replaces the M05 pause button.
            const menuButton = page.locator('.toy-touch-button[data-toy-binding="Touch.Menu"]');
            assert(await menuButton.isVisible(), "the touch menu button is visible");
            assert(
              !(await page.locator(".toy-pause-button").isVisible()),
              "the M05 pause button gives way to the menu button",
            );
            await menuButton.tap();
            await waitForScreens(page, ["pause"]);
            await frames(page, 20);
            assertEquals(await smallTargets(page, MIN_TARGET_PX), []);
            // deno-lint-ignore no-window
            await page.evaluate(() => window.__toyart!.setLocale("de"));
            await frames(page, 3);
            assertEquals(await overflowing(page), []);
            assertEquals(await smallTargets(page, MIN_TARGET_PX), []);
            assertEquals(consoleErrors, []);
          } finally {
            await close();
          }
        });
      }

      await t.step(
        "dev tools: dev console spawn, Dev Tools Panel time scale, wireframe, physics debug",
        async () => {
          const { page, consoleErrors, close } = await openUiPage(browser);
          try {
            const prefabCount = () =>
              // deno-lint-ignore no-window
              page.evaluate(() => window.__toyart!.find({ with: ["prefabInstance"] }).length);
            const before = await prefabCount();
            await tap(page, "Backquote");
            const input = page.locator("[data-toyart-dev-console] input");
            await input.waitFor({ state: "visible" });
            await input.fill("spawn prefab.gear 0 1 0");
            await input.press("Enter");
            await page.waitForFunction(
              // deno-lint-ignore no-window
              (count) => window.__toyart!.find({ with: ["prefabInstance"] }).length >= count,
              before + GEAR_PREFAB_ENTITIES,
            );
            assertEquals(await prefabCount(), before + GEAR_PREFAB_ENTITIES);
            await input.press("Escape");
            await input.waitFor({ state: "hidden" });

            await tap(page, "F2");
            const tool = (name: string) => page.locator(`[data-toyart-dev-tool="${name}"]`);
            await tool("timeScale").waitFor({ state: "visible" });
            await tool("timeScale").evaluate((element) => {
              const slider = element as HTMLInputElement;
              slider.value = "0.5";
              slider.dispatchEvent(new Event("input", { bubbles: true }));
              slider.dispatchEvent(new Event("change", { bubbles: true }));
            });
            await frames(page, 2);
            // deno-lint-ignore no-window
            assertEquals(await page.evaluate(() => window.__toyart!.state().timeScale), 0.5);
            await tool("wireframe").click();
            await frames(page, 2);
            // deno-lint-ignore no-window
            assertEquals(await page.evaluate(() => window.__toyart!.renderInfo().wireframe), true);
            const playerY = () =>
              page.evaluate(() => {
                // deno-lint-ignore no-window
                const automation = window.__toyart!;
                const [player] = automation.find({ with: ["playerInput", "transform"] });
                const transform = automation.get(player, "transform") as {
                  position: { y: number };
                };
                return transform.position.y;
              });
            const groundY = await playerY();
            await tool("physicsDebug").focus();
            await page.keyboard.press("Space");
            await frames(page, 2);
            // deno-lint-ignore no-window
            assertEquals(await page.evaluate(() => window.__toyart!.physicsDebug()), true);
            await frames(page, 8);
            assert(
              Math.abs((await playerY()) - groundY) < 0.1,
              "Space on the focused checkbox drives no jump",
            );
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
