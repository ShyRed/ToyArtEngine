/**
 * `deno task assets:import` / `assets:check` (M04 §11.1, §11.2): imports every Project's content
 * (meshes to Meshopt GLB, PNG to KTX2, documents checked) and writes the Asset Manifests.
 *
 * Usage:
 *   deno run --allow-read --allow-write --allow-env tools/assets/import.ts [--check] [--migrate] [--project <dir>]
 *
 * `--check` writes nothing and exits 1 listing every file that would change (TAE7105), every
 * non-canonical content file and every error; `--migrate` rewrites documents to the current
 * versions; `--project <dir>` imports one project folder instead of every `apps/*`.
 *
 * @module
 */

import { assetsErrors } from "@toyart/assets";
import type { ToyArtError } from "@toyart/core";
import { importProject, type ProjectImportReport } from "./import_project.ts";
import { findProjects, projectArgument, projectLabel, REPOSITORY_ROOT } from "./projects.ts";

/** Parsed command-line options. */
export interface ImportCommand {
  readonly check: boolean;
  readonly migrate: boolean;
  readonly project?: string;
}

/** Parses the command line. */
export function parseImportArgs(args: readonly string[]): ImportCommand {
  const project = projectArgument(args);
  return {
    check: args.includes("--check"),
    migrate: args.includes("--migrate"),
    ...(project === undefined ? {} : { project }),
  };
}

/** The outcome of a whole run: per-project reports plus whether it failed. */
export interface ImportRun {
  readonly reports: readonly ProjectImportReport[];
  /** Every error, with `check` including TAE7105 per project with changes. */
  readonly errors: readonly ToyArtError[];
  /** How the output names each report's Project (`projectLabel`), in the order of `reports`. */
  readonly labels: readonly string[];
}

/** Runs the import (or check) for every project `command` selects. */
export async function runImport(
  command: ImportCommand,
  root = REPOSITORY_ROOT,
): Promise<ImportRun> {
  const projects = await findProjects({
    root,
    ...(command.project === undefined ? {} : { project: command.project }),
  });
  const reports: ProjectImportReport[] = [];
  const errors: ToyArtError[] = [];
  const labels = projects.map(projectLabel);
  for (const [index, project] of projects.entries()) {
    const report = await importProject(project, {
      check: command.check,
      migrate: command.migrate,
      schemasRoot: root,
    });
    reports.push(report);
    errors.push(...report.errors);
    if (command.check && report.changed.length > 0) {
      errors.push(assetsErrors.importOutOfDate({
        count: report.changed.length,
        files: report.changed.map((file) => `${labels[index]}:${file}`),
      }));
    }
  }
  return { reports, errors, labels };
}

if (import.meta.main) {
  const command = parseImportArgs(Deno.args);
  const run = await runImport(command);
  for (const [index, report] of run.reports.entries()) {
    for (const warning of report.warnings) console.warn(warning.message);
    const verb = command.check ? "would change" : "changed";
    console.log(
      `assets:${command.check ? "check" : "import"} ${
        run.labels[index]
      }: ${report.changed.length} file(s) ${verb}, ${
        Object.keys(report.manifest.assets).length
      } Asset(s).`,
    );
  }
  for (const error of run.errors) console.error(error.message);
  if (run.errors.length > 0) Deno.exit(1);
}
