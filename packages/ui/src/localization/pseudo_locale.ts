/**
 * The Pseudo-locale (QA-23, M22 contract §19.2): `qps`, generated from `en` when it is looked up,
 * so every text of the Game and the engine shows how the UI copes with longer, accented text.
 * {@link pseudoLocalize} accents the letters, pads the text by 40 % of its length with `~` groups
 * (separated by spaces, so lines can still wrap) and wraps it in `⟦ ⟧`, which shows clipped ends
 * at a glance. ICU placeholders (`{name}`, `{count, plural, …}`) stay as they are, so arguments
 * and Glyph arguments still format.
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

/**
 * The Pseudo-locale form of `text` (see the module doc). Placeholders are kept with everything
 * inside their braces (nested plural branches included); an unbalanced `{` keeps the rest as it is.
 */
export function pseudoLocalize(text: string): string {
  let out = "";
  let visible = 0;
  let depth = 0;
  for (const char of text) {
    if (char === "{") depth += 1;
    if (depth > 0) {
      out += char;
      if (char === "}") depth -= 1;
      continue;
    }
    out += ACCENTS[char] ?? char;
    visible += 1;
  }
  return `⟦${out}${padding(visible)}⟧`;
}
