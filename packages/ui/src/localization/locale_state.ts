/**
 * Which locale a runtime asked for and which one it resolved to (M05 contract §10.3). The initial
 * request order is the `ui.locale` option, `navigator.languages` (browser only) and the default
 * locale; `settings.locale` arrives through `setLocale` (the settings glue), which pins a locale
 * until `setLocale(null)` returns to the initial order.
 *
 * @module
 */

import { ENGINE_FALLBACK_LOCALE } from "./engine_strings.ts";
import { resolveLocale } from "./resolve_locale.ts";

/** The initial request order (§10.3). */
export interface LocaleRequest {
  /** The `ui.locale` option. */
  readonly option: string | undefined;
  /** `navigator.languages` (browser only; headless returns []). */
  readonly browser: () => readonly string[];
  /** The project's default locale. */
  readonly defaultLocale: string;
}

/** The requested and resolved locale of one runtime. */
export class LocaleState {
  /** The resolved locale (one of the available locales). */
  locale = "";
  readonly #request: LocaleRequest;
  readonly #available: () => readonly string[];
  #pinned: string | null = null;

  constructor(request: LocaleRequest, available: () => readonly string[]) {
    this.#request = request;
    this.#available = available;
    this.resolve();
  }

  /** True while no locale is pinned. */
  get followsBrowser(): boolean {
    return this.#pinned === null;
  }

  /** The pinned locale, else the first entry of the initial request order. */
  get requested(): string {
    return this.#pinned ?? this.#initialOrder()[0];
  }

  /** Pins `locale` (null: back to the initial order); true when the request changed. */
  request(locale: string | null): boolean {
    if (locale === this.#pinned) return false;
    this.#pinned = locale;
    return true;
  }

  /** Re-resolves against the available locales; true when the resolved locale changed. */
  resolve(): boolean {
    const available = this.#available();
    const wanted = this.#pinned === null ? this.#initialOrder() : [this.#pinned];
    const next = resolveLocale(wanted, available, this.#fallback(available));
    if (next === this.locale) return false;
    this.locale = next;
    return true;
  }

  /** The pinned locale when no table matches it, even by language (TAE9503), else null. */
  unknownRequest(): string | null {
    if (this.#pinned === null) return null;
    const matched = resolveLocale([this.#pinned], this.#available(), "");
    return matched === "" ? this.#pinned : null;
  }

  #initialOrder(): string[] {
    const order: string[] = [];
    if (this.#request.option !== undefined) order.push(this.#request.option);
    order.push(...this.#request.browser(), this.#request.defaultLocale);
    return order;
  }

  /** The default locale when a table has it, else the engine fallback. */
  #fallback(available: readonly string[]): string {
    const preferred = resolveLocale([this.#request.defaultLocale], available, "");
    return preferred === "" ? ENGINE_FALLBACK_LOCALE : preferred;
  }
}
