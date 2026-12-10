import { assertEquals, assertThrows } from "@std/assert";
import { demoLoadUrl, DOWNLOAD_LOADS, downloadReportFile } from "./download_loads.ts";

Deno.test("the demo download budget is measured at low and at the desktop Quality high", () => {
  assertEquals(DOWNLOAD_LOADS.map((load) => load.quality), ["low", "high"]);
  // `perf:check --download` and the CI artifact read the full-variant (high) report.
  assertEquals(downloadReportFile("high"), "download-report.json");
  assertEquals(downloadReportFile("low"), "download-report-low.json");
  const files = DOWNLOAD_LOADS.map((load) => load.reportFile);
  assertEquals(new Set(files).size, files.length, "each load writes its own report");
});

Deno.test("demoLoadUrl sets the Quality of the cold load", () => {
  assertEquals(
    demoLoadUrl("http://localhost:4174/", "high"),
    "http://localhost:4174/?renderer=webgl2&automation=1&seed=1&quality=high",
  );
  assertEquals(
    demoLoadUrl("http://localhost:4174", "low"),
    "http://localhost:4174/?renderer=webgl2&automation=1&seed=1&quality=low",
  );
  assertThrows(() => downloadReportFile("ultra" as never));
});
