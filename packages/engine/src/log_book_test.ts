/**
 * The automation log book keeps what was logged, not what the logged objects hold later (§8.5).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { getLogger } from "@toyart/core";
import { createLogBook } from "./log_book.ts";

Deno.test("a record's data is copied when logged, so later writes do not change it", () => {
  const book = createLogBook();
  try {
    const position = { x: 1, z: 2 };
    getLogger("engineTestLogBook").info("prop added", { at: position });
    position.x = 99; // the live Component object moves on
    const [record] = book.records().filter((r) => r.category === "engineTestLogBook");
    assertEquals(record.data, { at: { x: 1, z: 2 } });
  } finally {
    book.dispose();
  }
});
