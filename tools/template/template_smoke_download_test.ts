/**
 * The `download` step's commands and report path (M22 §18): the automation build goes to its own
 * folder (never the Game's `client/dist/`), `vite preview` serves exactly that folder on loopback,
 * and the report lands in `TOYART_TEMPLATE_REPORT_DIR/<template>/` when CI sets it.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  DOWNLOAD_DIST_FOLDER,
  downloadBuildArguments,
  downloadPreviewArguments,
  downloadReportPath,
} from "./template_smoke_download.ts";
import { stepsForMode } from "./template_smoke_arguments.ts";

Deno.test("the automation build goes to its own folder and preview serves that folder", () => {
  const outDir = `/tmp/smoke/${DOWNLOAD_DIST_FOLDER}`;
  const build = downloadBuildArguments(outDir);
  assertEquals(build.slice(0, 2), ["task", "build"]);
  assertEquals(build[build.indexOf("--outDir") + 1], outDir);
  assert(!build.some((arg) => arg.endsWith("client/dist")));
  const preview = downloadPreviewArguments(outDir, 4321);
  assert(preview.includes("preview") && preview.includes("--strictPort"));
  assertEquals(preview[preview.indexOf("--outDir") + 1], outDir);
  assertEquals(preview[preview.indexOf("--port") + 1], "4321");
  assertEquals(preview[preview.indexOf("--host") + 1], "127.0.0.1");
});

Deno.test("the download report goes to the CI report folder per template, else the temp folder", () => {
  assertEquals(downloadReportPath("toyart-game", "/tmp/s", ""), "/tmp/s/download-report.json");
  assertEquals(
    downloadReportPath("toyart-topdown", "/tmp/s", "/r/template-report/"),
    "/r/template-report/toyart-topdown/download-report.json",
  );
});

Deno.test("--mode run checks the download budget after the browser step", () => {
  const ids = stepsForMode("run", "toyart-sidescroller").map((step) => step.id);
  assertEquals(ids.indexOf("download"), ids.indexOf("browser") + 1);
  assert(!stepsForMode("aot").some((step) => step.id === "download"));
});
