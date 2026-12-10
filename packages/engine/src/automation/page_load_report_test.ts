/**
 * `__toyart.loadReport()` (M22 contract §18): the First Playable Set as paths: the document first,
 * then every same-origin resource that started before the first playable Frame, each once, in
 * fetch order, without query or hash; null before that Frame and without a page.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { firstPlayableResources, pageLoadReport } from "./page_load_report.ts";

const PAGE = "http://localhost:4174/?level=shelfOne&automation=1";

Deno.test("firstPlayableResources: same-origin entries before the mark, the document first", () => {
  const entries = [
    { name: "http://localhost:4174/assets/index-a.js", startTime: 5 },
    { name: "http://localhost:4174/assets/index-b.css", startTime: 6 },
    { name: "https://cdn.example.test/font.woff2", startTime: 7 },
    { name: "http://localhost:4174/assets/index-a.js?v=2", startTime: 8 },
    { name: "data:image/png;base64,AAAA", startTime: 9 },
    { name: "http://localhost:4174/content/manifest.json#x", startTime: 10 },
    { name: "http://localhost:4174/assets/rapier-c.js", startTime: 900 },
    { name: "http://localhost:4174/assets/late.js", startTime: 1000 },
  ];
  assertEquals(firstPlayableResources(entries, 1000, PAGE), [
    "/",
    "/assets/index-a.js",
    "/assets/index-b.css",
    "/content/manifest.json",
    "/assets/rapier-c.js",
  ]);
});

Deno.test("pageLoadReport: null before the first playable Frame or without a page", () => {
  const source = {
    location: { href: PAGE },
    performance: {
      getEntriesByType: (type: string) =>
        type === "resource" ? [{ name: "http://localhost:4174/assets/a.js", startTime: 1 }] : [],
    },
  };
  assertEquals(pageLoadReport(null, source), null);
  assertEquals(pageLoadReport(12.4, {}), null);
  assertEquals(pageLoadReport(12.4, source), {
    firstPlayableMs: 12,
    resources: ["/", "/assets/a.js"],
  });
  assertEquals(pageLoadReport(12, { location: { href: PAGE } }), {
    firstPlayableMs: 12,
    resources: ["/"],
  });
});
