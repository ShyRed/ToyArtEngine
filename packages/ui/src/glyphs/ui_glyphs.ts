/**
 * The Glyph part of the ui runtime (`createGlyphs`, INP-08, UI-13, M05 contract §9): `ui.glyphs`
 * (the active Glyph Set, the gamepad face-button style, descriptions, accessible labels and
 * rendering) and the per-Overlay registration `<toy-glyph>` uses to find its Game.
 *
 * `describe` answers "how it looks": the active Glyph Set's entry, else the engine default with
 * layout-aware keycap labels. `label` answers "what it is called": a character key's visible label
 * (WCAG 2.5.3), a composite's key labels joined with spaces, else `engine.keycap.<code>` or
 * `engine.control.<id>` (`engine.control.numbered.<n>` for face buttons in the numbered style).
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { type Binding, type BindingDeviceKind, formatBinding } from "@toyart/input";
import type { UiFramePart } from "../bindings/flush.ts";
import type { UiDocument, UiElement } from "../dom/ui_dom.ts";
import { uiErrors } from "../ui_errors.ts";
import type { MenuInput } from "../screens/menu_input.ts";
import type { UiPartDeps } from "../ui_runtime.ts";
import { controlShape, isCharacterKey, isKeyControl } from "./control_shapes.ts";
import { glyphWithLabels } from "./default_glyphs.ts";
import type { GlyphDescription, GlyphSetDocument } from "./glyph_set_format.ts";
import { FACE_NUMBERS } from "./glyph_shapes.ts";
import { createGlyphTemplateCache, glyphNodeOf, instantiateGlyph } from "./glyph_templates.ts";
import { KeyboardLabels, type LayoutHost } from "./keyboard_labels.ts";
import { registerOverlayRuntime, unregisterOverlayRuntime } from "./toy_glyph_element.ts";
import { defineToyGlyphElement } from "./toy_glyph_element.ts";

/** Face-button style of the engine default Glyphs (Player setting). */
export type GamepadGlyphStyle = "position" | "numbered";

/** `ui.glyphs`. */
export interface UiGlyphs {
  /** Asset ID of the active Glyph Set; null = engine defaults only. */
  readonly set: string | null;
  /** Loads and activates a Glyph Set (assets.document), or null for the defaults. */
  use(id: string | null): Promise<void>;
  /** Face-button style of the engine defaults (Player setting). */
  gamepadStyle: GamepadGlyphStyle;
  describe(control: Binding): GlyphDescription;
  /** Accessible name of a control in the current locale. */
  label(control: Binding): string;
  /** A detached <svg> for the control (custom widgets). */
  render(control: Binding, document: UiDocument): UiElement;
  /** Increments when the set, the style or the keyboard layout labels change. */
  readonly version: number;
}

/** Engine-internal additions `bindGlyph` uses (not part of the public API). */
export interface UiGlyphsInternal extends UiGlyphs {
  /** Logs TAE9506 once per target and device of this runtime. */
  warnUnbound(target: string, device: BindingDeviceKind): void;
  /** The runtime's Menu Input, which Glyphs read (M20 §5). */
  readonly menuInput: MenuInput;
}

/** The Glyph part: `ui.glyphs` plus the Overlay registration. */
export interface UiGlyphsPart extends UiFramePart {
  readonly glyphs: UiGlyphs;
  /** Registers the Overlay root for `<toy-glyph>` lookup and defines the element on `registry`. */
  attach(root: UiElement, registry: CustomElementRegistry | null): void;
  /** Drops the registration of the attached root. */
  detach(): void;
}

/** The Overlay document's window, where it has one (browser documents; fakes have none). */
interface DocumentWithView {
  readonly defaultView?: LayoutHost | null;
}

/** Creates the Glyph part of one runtime. */
export function createGlyphs(deps: UiPartDeps): UiGlyphsPart {
  const log = getLogger("ui");
  const templates = createGlyphTemplateCache();
  const warned = new Set<string>();
  let setId: string | null = null;
  let setDocument: GlyphSetDocument | null = null;
  let style: GamepadGlyphStyle = "position";
  let version = 0;
  let templateVersion = "";
  let root: UiElement | null = null;
  let useRequest = 0;
  let unsubscribeAssets: (() => void) | null = null;

  const bump = () => {
    version += 1;
  };
  const keyboard = new KeyboardLabels(bump);
  const localization = () => deps.ui.localization;
  /** The visible keycap label of a key code in the current locale. */
  const keyLabel = (code: string): string =>
    isCharacterKey(code)
      ? keyboard.label(code, localization().locale)
      : localization().t(`engine.keycap.${code}`);

  const loadSet = async (id: string): Promise<GlyphSetDocument> => {
    const document = await deps.assets.document<GlyphSetDocument>(id);
    if (document.type !== "glyphSet") {
      throw uiErrors.invalidUiArguments({ site: `ui.glyphs.use("${id}")` }, [
        { path: id, message: `is a "${document.type}" document, not a glyphSet` },
      ]);
    }
    return document;
  };
  const watchAssets = () => {
    if (unsubscribeAssets !== null) return;
    unsubscribeAssets = deps.assets.onChange((change) => {
      if (change.id !== setId || change.kind === "removed") return;
      const id = change.id;
      loadSet(id).then((document) => {
        if (setId !== id) return;
        setDocument = document;
        bump();
      }).catch((error) => log.error(`Glyph Set ${id}: ${String(error)}`));
    });
  };

  const glyphs: UiGlyphsInternal = {
    get set() {
      return setId;
    },
    async use(id) {
      const request = ++useRequest;
      if (id === null) {
        if (setId === null) return;
        setId = null;
        setDocument = null;
        bump();
        return;
      }
      watchAssets();
      const document = await loadSet(id);
      if (request !== useRequest) return;
      setId = id;
      setDocument = document;
      bump();
    },
    get gamepadStyle() {
      return style;
    },
    set gamepadStyle(next: GamepadGlyphStyle) {
      if (next === style) return;
      style = next;
      bump();
    },
    describe(control) {
      if (typeof control === "string" && setDocument !== null) {
        const entry = setDocument.glyphs[control];
        if (entry !== undefined) return entry;
      }
      return glyphWithLabels(control, style, keyLabel);
    },
    label(control) {
      if (typeof control !== "string") {
        const keys = control.composite === "2d"
          ? [control.up, control.down, control.left, control.right]
          : [control.negative, control.positive];
        return keys.map(keyLabel).join(" ");
      }
      if (control === "WASD") return ["KeyW", "KeyA", "KeyS", "KeyD"].map(keyLabel).join(" ");
      if (isKeyControl(control)) return keyLabel(control);
      const shape = controlShape(control);
      if (shape?.kind === "face" && style === "numbered") {
        return localization().t(`engine.control.numbered.${FACE_NUMBERS[shape.position]}`);
      }
      return localization().t(`engine.control.${control}`);
    },
    render(control, document) {
      const key = `${version}|${localization().version}`;
      if (key !== templateVersion) {
        templates.clear();
        templateVersion = key;
      }
      const node = templates.get(
        `${formatBinding(control)}|${style}`,
        () => glyphNodeOf(glyphs.describe(control), style),
      );
      return instantiateGlyph(node, document);
    },
    get version() {
      return version;
    },
    warnUnbound(target, device) {
      const id = `${target}|${device}`;
      if (warned.has(id)) return;
      warned.add(id);
      log.warn(uiErrors.unboundGlyph({ target, device }));
    },
    menuInput: deps.input,
  };

  return {
    glyphs,
    attach(overlayRoot, registry) {
      root = overlayRoot;
      registerOverlayRuntime(overlayRoot, deps.ui);
      if (registry !== null) defineToyGlyphElement(registry);
      const host = (deps.document as DocumentWithView | null)?.defaultView ?? null;
      keyboard.attach(host).catch(() => {});
    },
    detach() {
      if (root !== null) unregisterOverlayRuntime(root);
      root = null;
      keyboard.detach();
    },
    dispose() {
      unsubscribeAssets?.();
      unsubscribeAssets = null;
      keyboard.detach();
      templates.clear();
    },
  };
}
