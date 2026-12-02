import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { evaluateGrammar } from "./evaluate_grammar.ts";
import { COTTAGE_RULES, type GrammarRule } from "./grammar_rules.ts";

const lot = { width: 4, depth: 2 };
const params = { floorHeight: 1, totalHeight: 3 };

function tae7912(rules: readonly GrammarRule[], options = {}): string {
  const error = assertThrows(() => evaluateGrammar(rules, { seed: 1, params, lot, ...options }));
  assert(isToyArtError(error) && error.code === "TAE7912", String(error));
  return error.message;
}

Deno.test("extrude sets the height, repeat fits equal parts, split shares the rest by weight", () => {
  const rules: GrammarRule[] = [
    { symbol: "Lot", op: "extrude", height: "totalHeight", then: "Mass" },
    { symbol: "Mass", op: "repeat", axis: "y", size: "floorHeight", then: "Floor" },
    {
      symbol: "Floor",
      op: "split",
      axis: "x",
      parts: [{ size: 1, then: "A" }, { size: "1r", then: null }, { size: "2r", then: "B" }],
    },
  ];
  const { terminals } = evaluateGrammar(rules, { seed: 1, params, lot });
  assertEquals(terminals.map((s) => s.symbol), ["A", "B", "A", "B", "A", "B"]);
  const b = terminals[1];
  assertAlmostEquals(b.size.x, 2);
  assertAlmostEquals(b.min.x, 0);
  assertAlmostEquals(b.size.y, 1);
  assertEquals([b.index, b.count], [2, 3]);
  assertAlmostEquals(terminals[5].min.y, 2);
});

Deno.test("repeat stretches parts to fill and keeps at least one", () => {
  const rules: GrammarRule[] = [{
    symbol: "Lot",
    op: "repeat",
    axis: "x",
    size: "1.5",
    then: "Cell",
  }];
  const { terminals } = evaluateGrammar(rules, { seed: 1, params, lot });
  assertEquals(terminals.length, 2);
  assertAlmostEquals(terminals[0].size.x, 2);
  const wide: GrammarRule[] = [{
    symbol: "Lot",
    op: "repeat",
    axis: "x",
    size: "10",
    then: "Cell",
  }];
  assertEquals(evaluateGrammar(wide, { seed: 1, params, lot }).terminals.length, 1);
});

Deno.test("attach records pieces and continues on the same scope", () => {
  const { attachments, terminals } = evaluateGrammar(COTTAGE_RULES, {
    seed: 1,
    params: { floorHeight: 1.2, totalHeight: 2.4 },
    lot: { width: 3, depth: 3 },
  });
  assertEquals(attachments.map((a) => `${a.piece}@${a.at}`), [
    "floor@bottom",
    "roof@top",
    "chimney@top",
    "door@front",
    "wall@faces",
    "wall@faces",
  ]);
  assertEquals(terminals.length, 0); // an attach without `then` ends its branch
  assertAlmostEquals(attachments[5].scope.min.y, 1.2);
});

Deno.test("several rules for a symbol are picked by weight with the shape's seed", () => {
  const rules: GrammarRule[] = [
    { symbol: "Lot", op: "repeat", axis: "x", size: "0.1", then: "Pick" },
    { symbol: "Pick", op: "attach", piece: "wall", at: "front", weight: 3 },
    { symbol: "Pick", op: "attach", piece: "fence", at: "front", weight: 1 },
  ];
  const first = evaluateGrammar(rules, { seed: 5, params, lot }).attachments.map((a) => a.piece);
  const again = evaluateGrammar(rules, { seed: 5, params, lot }).attachments.map((a) => a.piece);
  assertEquals(first, again);
  const walls = first.filter((piece) => piece === "wall").length;
  assert(walls > 22 && walls < 38, `${walls} of 40 walls`);
});

Deno.test("TAE7912: unknown params, non-positive sizes, misplaced weights, limits", () => {
  assert(
    tae7912([{ symbol: "Lot", op: "extrude", height: "roofHeight", then: "X" }]).includes(
      "roofHeight",
    ),
  );
  tae7912([{ symbol: "Lot", op: "extrude", height: 0, then: "X" }]);
  tae7912([{ symbol: "Lot", op: "repeat", axis: "x", size: "2r", then: "X" }]);
  tae7912([{ symbol: "Lot", op: "attach", piece: "wall", at: "front", weight: 0 }]);
  tae7912([{ symbol: "Lot", op: "attach", piece: "wall", at: "front", then: "Lot" }]);
  const many: GrammarRule[] = [
    { symbol: "Lot", op: "repeat", axis: "x", size: "0.0005", then: "A" },
  ];
  assert(tae7912(many).includes("4096"));
});
