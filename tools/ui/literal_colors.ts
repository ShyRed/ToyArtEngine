/**
 * The literal colour scanner behind `no_literal_colors_scan_test.ts` (UI-19, M22 contract §3.4,
 * invariant 1): extracts the CSS text of a TypeScript source and finds every literal colour in it.
 *
 * CSS text is:
 *
 * - every string and template literal of a CSS module (a file whose name contains `css`);
 * - elsewhere, template literals assigned to a `*_CSS` constant or returned from a `*Css`
 *   function, `style="…"` attribute values, JSX `style={{…}}` objects, and `.style.<prop> = …`,
 *   `.style.cssText = …` and `.style.setProperty(…)` assignments.
 *
 * A literal colour is a `#hex` (3, 4, 6 or 8 digits), a colour function (`rgb(`, `rgba(`, `hsl(`,
 * `hsla(`, `oklch(`, `oklab(`, `color(`, `lab(`, `lch(`) or a CSS named colour; `transparent`,
 * `currentColor` and `inherit` are allowed.
 *
 * @module
 */

/** One literal colour: 1-based line and the literal. */
export interface LiteralColor {
  readonly line: number;
  readonly literal: string;
}

/** The CSS named colours (CSS Color 4), without `transparent` and `currentcolor`. */
const NAMED_COLORS = (
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue " +
  "blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk " +
  "crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki " +
  "darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen " +
  "darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue " +
  "dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite " +
  "gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki " +
  "lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan " +
  "lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen " +
  "lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen " +
  "magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen " +
  "mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream " +
  "mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid " +
  "palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum " +
  "powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
  "seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen " +
  "steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
).split(" ");

/** Every literal colour pattern; a match's text is the literal. */
const COLOR_PATTERN = new RegExp(
  [
    "(?<![\\w&-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\\w-])",
    "(?<![\\w-])(?:rgba?|hsla?|oklch|oklab|color|lab|lch)\\(",
    `(?<![\\w.#\\[\\$/-])(?:${NAMED_COLORS.join("|")})(?![\\w./-])`,
  ].join("|"),
  "gi",
);

/** A piece of CSS text and the offset where it starts in the source. */
interface CssPiece {
  readonly start: number;
  readonly text: string;
}

/** The literals of a source: string and template literals with their offsets. */
function literals(source: string): { start: number; end: number; template: boolean }[] {
  const found: { start: number; end: number; template: boolean }[] = [];
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    if (char === "/" && source[i + 1] === "/") {
      i = source.indexOf("\n", i);
      if (i < 0) break;
      continue;
    }
    if (char === "/" && source[i + 1] === "*") {
      const close = source.indexOf("*/", i + 2);
      i = close < 0 ? source.length : close + 2;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      const start = i;
      i += 1;
      let depth = 0;
      while (i < source.length) {
        const c = source[i];
        if (c === "\\") {
          i += 2;
          continue;
        }
        if (char === "`" && c === "$" && source[i + 1] === "{") depth++;
        else if (char === "`" && c === "}" && depth > 0) depth--;
        else if (c === char && depth === 0) break;
        else if (c === "\n" && char !== "`") break;
        i += 1;
      }
      found.push({ start, end: i + 1, template: char === "`" });
    }
    i += 1;
  }
  return found;
}

/** The name of the nearest enclosing `function <name>` before `offset` (a heuristic). */
function enclosingFunction(source: string, offset: number): string | null {
  const before = source.slice(0, offset);
  const matches = [...before.matchAll(/function\s+(\w+)\s*[(<]/g)];
  return matches.length === 0 ? null : matches[matches.length - 1][1];
}

/** The CSS text of a source (see the module doc for what counts). */
export function cssPieces(path: string, source: string): CssPiece[] {
  const pieces: CssPiece[] = [];
  const cssModule = /css/i.test(path.split(/[\\/]/).pop() ?? "");
  for (const literal of literals(source)) {
    const text = source.slice(literal.start, literal.end);
    if (/^["'`](?:\.{1,2}\/|@|npm:|jsr:)/.test(text)) continue; // a module specifier
    const lead = source.slice(Math.max(0, literal.start - 200), literal.start);
    const assignedToCss = /\b[A-Z0-9_]*_CSS\b[^;=\n]*=\s*(?:\w+\s*\+\s*)*$/.test(lead);
    const returnedFromCss = literal.template &&
      (enclosingFunction(source, literal.start) ?? "").endsWith("Css");
    if (cssModule || assignedToCss || returnedFromCss) {
      pieces.push({ start: literal.start, text });
    }
  }
  const patterns = [
    /style="[^"]*"/g,
    /style=\{\{[^}]*\}\}/g,
    /\.style\.(?:\w+)\s*=\s*[^;\n]+/g,
    /\.style\.setProperty\([^)]*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      pieces.push({ start: match.index, text: match[0] });
    }
  }
  return pieces;
}

/** Every literal colour in the CSS text of `source`, in source order, once per position. */
export function findLiteralColors(path: string, source: string): LiteralColor[] {
  const seen = new Set<number>();
  const found: { offset: number; literal: string }[] = [];
  for (const piece of cssPieces(path, source)) {
    for (const match of piece.text.matchAll(COLOR_PATTERN)) {
      const offset = piece.start + match.index;
      if (seen.has(offset)) continue;
      seen.add(offset);
      found.push({ offset, literal: match[0] });
    }
  }
  found.sort((a, b) => a.offset - b.offset);
  return found.map(({ offset, literal }) => ({
    line: source.slice(0, offset).split("\n").length,
    literal,
  }));
}
