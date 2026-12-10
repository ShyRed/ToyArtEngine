/**
 * The localization part of the ui runtime (`createLocalization`, UI-08, M05 contract §5.2, §10.3,
 * §10.5): `ui.localization` (locales, the per-key fallback chain, `t`, number and date formatting,
 * table loading and hot reload), `ui.message` and `ui.localize`.
 *
 * Lookup for key `k` in the resolved locale `L`: the Game tables of `L`, of `L`'s language, of the
 * default locale, then the engine tables in the same order and finally the engine `en` table. The
 * engine `en` and `de` tables are code-imported JSON (like Style Presets, ADR 0039); since M22
 * (§2.3) the `de` table loads on demand when a lookup chain needs it, counted by the Work Queue
 * `ui-modules`, and the texts re-localize once it is there.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { loadDocument } from "@toyart/assets";
import type { Bound, Selector } from "../bindings/bound.ts";
import type { UiFramePart } from "../bindings/flush.ts";
import type { TextTarget } from "../dom/writers.ts";
import type { UiElement } from "../dom/ui_dom.ts";
import { uiErrors } from "../ui_errors.ts";
import type { UiPartDeps } from "../ui_runtime.ts";
import { type LocaleRequest, LocaleState } from "./locale_state.ts";
import { localizeTree } from "./localize_tree.ts";
import { bindMessage } from "./localized_message.ts";
import { formatMessageReporting, type MessageArgs } from "./message_format.ts";
import { type StringTableDocument, stringTableFormat } from "./string_table_format.ts";
import { createLocalizeContext } from "./localize_context.ts";
import { StringTables } from "./string_tables.ts";

export type { MessageArgs } from "./message_format.ts";

/** One selector per argument, compared one by one (no per-Frame object allocation). */
export type MessageArgSelectors = Readonly<Record<string, Selector<string | number | Date>>>;

/** `ui.localization`: the resolved locale, String Table lookup and formatting. */
export interface Localization {
  /** The resolved locale (one of `locales`). */
  readonly locale: string;
  /** The locale last asked for (settings, option or setLocale). */
  readonly requested: string;
  /** The project's default locale (option ui.defaultLocale, default "en"). */
  readonly defaultLocale: string;
  /** Locales with at least one loaded table (engine tables count), sorted. */
  readonly locales: readonly string[];
  /** Increments on setLocale (when the resolved locale changes), table load and hot reload. */
  readonly version: number;
  /**
   * Resolves and switches; a locale without a table logs TAE9503 and resolves by fallback. Persists
   * to settings (§13). `null` returns to "follow the browser": the stored `locale` is removed and the
   * initial request order applies again.
   */
  setLocale(locale: string | null): void;
  /** True while no locale is pinned (settings hold no `locale` and setLocale(null) or nothing was called). */
  readonly followsBrowser: boolean;
  /** The formatted message; a key missing in every table returns the key and logs TAE9502 once per key and locale. */
  t(key: string, args?: MessageArgs): string;
  /** True when some loaded table (the fallback chain included) has `key`; logs nothing. */
  has(key: string): boolean;
  /** `Intl.NumberFormat` in the resolved locale (cached per locale and options). */
  formatNumber(value: number, options?: Intl.NumberFormatOptions): string;
  /** `Intl.DateTimeFormat` in the resolved locale (cached per locale and options). */
  formatDate(value: Date | number, options?: Intl.DateTimeFormatOptions): string;
  /** Adds a table given as data (engine tables, tests); validated like a loaded document. */
  addTable(table: StringTableDocument): void;
  /**
   * Adds an engine table of an opt-in engine entry (`@toyart/engine/kit`, `@toyart/engine/screens`),
   * validated like a loaded document. It ranks with the engine tables, so Game tables still override
   * its keys; adding a table with the same id again replaces it.
   */
  addEngineTable(table: StringTableDocument): void;
  /** Loads tables by Asset ID (assets.document) and adds them; hot reload re-adds them (assets.onChange). */
  load(ids: readonly string[]): Promise<void>;
  /** Called after every change of `version`, `requested` or `followsBrowser`. */
  onChange(listener: () => void): () => void;
}

/** The localization part: `ui.localization`, `ui.message`, `ui.localize` and the flush hooks. */
export interface UiLocalizationPart extends UiFramePart {
  readonly localization: Localization;
  /**
   * Writes the String Table message `key` formatted with the arguments. Re-writes when any argument
   * changes or localization.version changes; at most once per flush.
   */
  message(target: TextTarget, key: string, args?: MessageArgSelectors): Bound<number>;
  /** Translates every [data-toy-text] / [data-toy-label] / [data-toy-title] element under root now and after every locale change; returns a stop function. */
  localize(root: UiElement): () => void;
}

/** What a browser document exposes for the initial request order (absent on fakes and headless). */
interface BrowserView {
  readonly defaultView?: { readonly navigator?: { readonly languages?: readonly string[] } } | null;
}

/**
 * True in dev and automation builds (the literal gate of M05 §15.2): the Pseudo-locale `qps` is
 * listed there only (M22 §19.2). Deno tests count as dev.
 */
function pseudoLocaleAvailable(): boolean {
  // @ts-expect-error: Vite replaces import.meta.env at build time; Deno does not declare it.
  return import.meta.env?.DEV !== false || import.meta.env?.VITE_TOYART_AUTOMATION === "true";
}

/** Creates the localization part of one runtime. */
export function createLocalization(deps: UiPartDeps): UiLocalizationPart {
  const log = getLogger("ui");
  const defaultLocale = deps.options.defaultLocale ?? "en";
  const tables = new StringTables(defaultLocale, {
    track: (loading) => deps.modules.track(loading),
    loaded: () => {
      refresh(true, false);
      checkUnknown();
      checkDeferredMissing();
    },
  });
  if (pseudoLocaleAvailable()) tables.enablePseudoLocale();
  const listeners = new Set<() => void>();
  const warned = new Set<string>();
  const roots = new Set<UiElement>();
  const loadedIds = new Set<string>();
  const numberFormats = new Map<string, Intl.NumberFormat>();
  const dateFormats = new Map<string, Intl.DateTimeFormat>();
  let version = 0;
  let scannedVersion = -1;
  let scannedRoot: UiElement | null = null;
  let pendingLoads = 0;
  // The tables of `options.strings` arrive in the ui Plugin's `load`; text looked up before
  // (mounted during a Plugin's `setup`) defers TAE9502 until they are in (as TAE9503 does).
  let awaitingOptionTables = (deps.options.strings?.length ?? 0) > 0;
  /** Keys looked up while tables were still loading, by "locale|key", checked once loads end. */
  const deferredMissing = new Map<string, { readonly key: string; readonly locale: string }>();
  let unsubscribeAssets: (() => void) | null = null;

  const browserLanguages = (): readonly string[] =>
    (deps.document as BrowserView | null)?.defaultView?.navigator?.languages ?? [];
  const initialRequest: LocaleRequest = {
    option: deps.options.locale,
    browser: browserLanguages,
    defaultLocale,
  };
  const state = new LocaleState(initialRequest, () => tables.locales);

  const warnOnce = (id: string, error: () => Parameters<typeof log.warn>[0]) => {
    if (warned.has(id)) return;
    warned.add(id);
    log.warn(error());
  };
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  /** Re-resolves after a request or table change; bumps the version when the locale changed. */
  const refresh = (tablesChanged: boolean, requestChanged: boolean) => {
    const localeChanged = state.resolve();
    if (localeChanged || tablesChanged) {
      version += 1;
      tables.setChain(state.locale);
      numberFormats.clear();
      dateFormats.clear();
    }
    if (localeChanged || tablesChanged || requestChanged) notify();
  };
  const loading = () => pendingLoads > 0 || awaitingOptionTables || tables.lazyPending > 0;
  const warnMissing = (key: string, locale: string) =>
    warnOnce(`key|${locale}|${key}`, () => uiErrors.missingString({ key, locale }));
  /** After the last pending load: TAE9502 for each deferred key that is still missing. */
  const checkDeferredMissing = () => {
    if (loading()) return;
    for (const { key, locale } of deferredMissing.values()) {
      if (tables.lookup(key) === null) warnMissing(key, locale);
    }
    deferredMissing.clear();
  };
  const checkUnknown = () => {
    const unknown = state.unknownRequest();
    if (unknown === null || loading()) return; // the Game's tables may still add the locale
    warnOnce(
      `locale|${unknown}`,
      () => uiErrors.unknownLocale({ locale: unknown, resolved: state.locale }),
    );
  };
  const addTableTo = (id: string, table: StringTableDocument) => {
    const checked = loadDocument(stringTableFormat, table, { registry: null });
    tables.addGame(id, checked);
    refresh(true, false);
  };
  const reload = async (id: string) => {
    const table = await deps.assets.document<StringTableDocument>(id);
    if (table.type !== "stringTable") {
      throw uiErrors.invalidUiArguments({ site: `ui.localization.load("${id}")` }, [
        { path: id, message: `is a "${table.type}" document, not a stringTable` },
      ]);
    }
    addTableTo(id, table);
  };
  const watchAssets = () => {
    if (unsubscribeAssets !== null) return;
    unsubscribeAssets = deps.assets.onChange((change) => {
      if (!loadedIds.has(change.id)) return;
      if (change.kind === "removed") {
        if (tables.removeGame(change.id)) refresh(true, false);
        return;
      }
      reload(change.id).catch((error) => log.error(`String Table ${change.id}: ${String(error)}`));
    });
  };

  tables.setChain(state.locale);

  const localization: Localization = {
    get locale() {
      return state.locale;
    },
    get requested() {
      return state.requested;
    },
    defaultLocale,
    get locales() {
      return tables.locales;
    },
    get version() {
      return version;
    },
    get followsBrowser() {
      return state.followsBrowser;
    },
    setLocale(next) {
      const requestChanged = state.request(next);
      refresh(false, requestChanged);
      if (next !== null) checkUnknown();
    },
    t(key, args) {
      const found = tables.lookup(key);
      if (found === null) {
        if (loading()) deferredMissing.set(`${state.locale}|${key}`, { key, locale: state.locale });
        else warnMissing(key, state.locale);
        return key;
      }
      return formatMessageReporting(
        found.message,
        args,
        found.locale,
        (argument) =>
          warnOnce(
            `arg|${key}|${argument}`,
            () => uiErrors.missingMessageArgument({ key, argument }),
          ),
      );
    },
    has: (key) => tables.lookup(key) !== null,
    formatNumber(value, options) {
      const cacheKey = options === undefined ? "" : JSON.stringify(options);
      let format = numberFormats.get(cacheKey);
      if (format === undefined) {
        format = new Intl.NumberFormat(state.locale, options);
        numberFormats.set(cacheKey, format);
      }
      return format.format(value);
    },
    formatDate(value, options) {
      const cacheKey = options === undefined ? "" : JSON.stringify(options);
      let format = dateFormats.get(cacheKey);
      if (format === undefined) {
        format = new Intl.DateTimeFormat(state.locale, options);
        dateFormats.set(cacheKey, format);
      }
      return format.format(value);
    },
    addTable(table) {
      addTableTo(table.id, table);
    },
    addEngineTable(table) {
      tables.addEngine(loadDocument(stringTableFormat, table, { registry: null }));
      refresh(true, false);
    },
    async load(ids) {
      watchAssets();
      pendingLoads += 1;
      try {
        for (const id of ids) {
          loadedIds.add(id);
          await reload(id);
        }
      } finally {
        pendingLoads -= 1;
        if (deps.options.strings?.every((id) => loadedIds.has(id)) ?? true) {
          awaitingOptionTables = false;
        }
        checkUnknown();
        checkDeferredMissing();
      }
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  const context = createLocalizeContext(deps, localization, tables, (error) => log.warn(error));

  return {
    localization,
    message: (target, key, args) => bindMessage(deps, localization, target, key, args),
    localize(root) {
      localizeTree(root, context);
      roots.add(root);
      return () => {
        roots.delete(root);
      };
    },
    write() {
      const overlayRoot = deps.overlay.root;
      if (version === scannedVersion && overlayRoot === scannedRoot) return;
      scannedVersion = version;
      scannedRoot = overlayRoot;
      // The Overlay root's `lang` has one writer: the overlay part (I1).
      if (overlayRoot !== null) localizeTree(overlayRoot, context);
      for (const root of roots) {
        if (overlayRoot === null || !overlayRoot.contains(root)) localizeTree(root, context);
      }
    },
    dispose() {
      unsubscribeAssets?.();
      unsubscribeAssets = null;
      roots.clear();
      listeners.clear();
    },
  };
}
