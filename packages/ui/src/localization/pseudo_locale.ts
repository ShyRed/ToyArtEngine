/**
 * The Pseudo-locale (QA-23, M22 contract §19.2): `qps`, generated from `en` when it is looked up,
 * so every text of the Game and the engine shows how the UI copes with longer, accented text.
 * {@link pseudoLocalize} accents the letters, pads the text by 40 % of its length with `~` groups
 * (separated by spaces, so lines can still wrap) and wraps it in `⟦ ⟧`, which shows clipped ends
 * at a glance. ICU placeholders (`{name}`, `{name, number}`) stay as they are, so arguments and
 * Glyph arguments still format; the case bodies of `plural`, `selectordinal` and `select`
 * arguments are message text, accented and counted toward the padding (keywords and `#` stay).
 *
 * Available in dev and automation builds only (`?locale=qps`, `__toyart.setLocale("qps")`); a
 * production build does not list the locale.
 *
 * @module
 */

/** The Pseudo-locale's code. */
export const PSEUDO_LOCALE = "qps";

/** The locale a Pseudo-locale text is generated from. */
export const PSEUDO_SOURCE_LOCALE = "en";

/** Extra length as a share of the text's visible length (TUNED: the +40 % of QA-23). */
export const PSEUDO_EXPANSION = 0.4;

/** Longest run of `~` in the padding; runs are separated by spaces. */
const PAD_GROUP = 5;

/** Accented forms of the ASCII letters (the rest stay as they are). */
const ACCENTS: Readonly<Record<string, string>> = {
  a: "á",
  b: "ƀ",
  c: "ç",
  d: "ð",
  e: "é",
  g: "ĝ",
  h: "ĥ",
  i: "í",
  j: "ĵ",
  k: "ķ",
  l: "ļ",
  n: "ñ",
  o: "ó",
  r: "ŕ",
  s: "š",
  t: "ţ",
  u: "ú",
  w: "ŵ",
  y: "ý",
  z: "ž",
  A: "Å",
  C: "Ç",
  D: "Ð",
  E: "É",
  G: "Ĝ",
  H: "Ĥ",
  I: "Í",
  J: "Ĵ",
  K: "Ķ",
  L: "Ļ",
  N: "Ñ",
  O: "Ö",
  R: "Ŕ",
  S: "Š",
  T: "Ţ",
  U: "Ü",
  W: "Ŵ",
  Y: "Ý",
  Z: "Ž",
};

/** The `~` padding for `visible` characters of text: groups of up to five, space-separated. */
function padding(visible: number): string {
  let left = Math.ceil(visible * PSEUDO_EXPANSION);
  let pad = "";
  while (left > 0) {
    const run = Math.min(PAD_GROUP, left);
    pad += " " + "~".repeat(run);
    left -= run + 1; // the space counts toward the length
  }
  return pad;
}

/** The argument types whose case bodies are message text (accented, counted toward the padding). */
const CHOICE_TYPES: ReadonlySet<string> = new Set(["plural", "selectordinal", "select"]);

/** The start of a choice argument: `{name, type,`. */
const CHOICE_HEADER = /^\{\s*[A-Za-z_][A-Za-z0-9_]*\s*,\s*([a-z]+)\s*,/;
/** A case keyword (`one`, `=0`, `other`, a select key) up to the `{` of its body. */
const CASE_KEY = /^\s*[^\s{}]+\s*\{/;
/** The `}` that closes a choice argument. */
const CHOICE_CLOSE = /^\s*\}/;

/** Pseudo-localized text and its visible length. */
interface PseudoText {
  readonly out: string;
  readonly visible: number;
}

/**
 * A scanner over one message: literal text is accented, a simple placeholder (`{name}`,
 * `{name, number}`) is copied, and a choice argument (`plural`, `selectordinal`, `select`) keeps
 * its name, type and case keywords while its case bodies are pseudo-localized in turn.
 */
class PseudoScanner {
  readonly #text: string;
  #at = 0;

  constructor(text: string) {
    this.#text = text;
  }

  /** The whole message; a stray `}` at the top level is copied as it is. */
  message(): PseudoText {
    let out = "";
    let visible = 0;
    for (;;) {
      const part = this.#body();
      out += part.out;
      visible += part.visible;
      if (this.#at >= this.#text.length) return { out, visible };
      out += "}";
      this.#at += 1;
    }
  }

  /** Text up to the end, or up to the `}` that closes the enclosing case body (not consumed). */
  #body(): PseudoText {
    const text = this.#text;
    let out = "";
    let visible = 0;
    while (this.#at < text.length) {
      const char = text[this.#at];
      if (char === "}") break;
      if (char === "{") {
        const argument = this.#argument();
        out += argument.out;
        visible += argument.visible;
      } else if (char === "'" && text[this.#at + 1] === "'") {
        // An escaped apostrophe.
        out += "''";
        visible += 1;
        this.#at += 2;
      } else if (char === "'" && (text[this.#at + 1] === "{" || text[this.#at + 1] === "}")) {
        // Quoted literal braces: copied up to the closing apostrophe.
        const close = text.indexOf("'", this.#at + 1);
        const end = close < 0 ? text.length : close + 1;
        out += text.slice(this.#at, end);
        visible += Math.max(0, end - this.#at - 2);
        this.#at = end;
      } else {
        const whole = String.fromCodePoint(text.codePointAt(this.#at)!);
        out += ACCENTS[whole] ?? whole;
        visible += 1;
        this.#at += whole.length;
      }
    }
    return { out, visible };
  }

  /** One `{…}` argument at the cursor; a choice counts as long as its longest case body. */
  #argument(): PseudoText {
    const text = this.#text;
    const start = this.#at;
    const header = CHOICE_HEADER.exec(text.slice(start));
    if (header === null || !CHOICE_TYPES.has(header[1])) return this.#verbatim(start);
    this.#at = start + header[0].length;
    let out = header[0];
    let longest = 0;
    for (let key = CASE_KEY.exec(text.slice(this.#at)); key !== null;) {
      out += key[0];
      this.#at += key[0].length;
      const body = this.#body();
      if (text[this.#at] !== "}") return this.#verbatim(start);
      out += `${body.out}}`;
      this.#at += 1;
      longest = Math.max(longest, body.visible);
      key = CASE_KEY.exec(text.slice(this.#at));
    }
    const close = CHOICE_CLOSE.exec(text.slice(this.#at));
    if (close === null) return this.#verbatim(start);
    out += close[0];
    this.#at += close[0].length;
    return { out, visible: longest };
  }

  /** Copies the argument at `start` up to its balanced `}` (or the end) as it is. */
  #verbatim(start: number): PseudoText {
    const text = this.#text;
    let depth = 0;
    let at = start;
    while (at < text.length) {
      const char = text[at++];
      if (char === "{") depth += 1;
      else if (char === "}" && --depth === 0) break;
    }
    this.#at = at;
    return { out: text.slice(start, at), visible: 0 };
  }
}

/**
 * The Pseudo-locale form of `text` (see the module doc). Simple placeholders (`{name}`,
 * `{name, number}`) are kept with everything inside their braces; a `plural`, `selectordinal` or
 * `select` argument keeps its name, type, case keywords and `#` while its case bodies are accented,
 * and its longest case counts toward the padding. A malformed argument is kept as it is.
 */
export function pseudoLocalize(text: string): string {
  const { out, visible } = new PseudoScanner(text).message();
  return `⟦${out}${padding(visible)}⟧`;
}
