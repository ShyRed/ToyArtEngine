/**
 * The cached Playwright install of CI: every CI and release job that opens Chromium installs it
 * through `.github/actions/install-playwright`, which runs `deno task e2e:install` with the
 * browsers and apt packages cached on the import map's Playwright version and the runner image.
 * A slow Ubuntu mirror took 4.5 minutes in that step on 2026-12-07 and cancelled two e2e shards at
 * their 10-minute limit.
 *
 * Needs --allow-read.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";

const ROOT = new URL("../../", import.meta.url);
const ACTION = ".github/actions/install-playwright/action.yml";
const WORKFLOWS = [".github/workflows/ci.yml", ".github/workflows/release.yml"];

/** The jobs of a workflow by id: the text from `  <id>:` under `jobs:` to the next job. */
function jobsOf(workflow: string): Map<string, string> {
  const jobs = new Map<string, string>();
  const body = workflow.slice(workflow.indexOf("\njobs:\n"));
  const starts = [...body.matchAll(/^ {2}([\w-]+):\s*$/gm)];
  starts.forEach((start, index) => {
    const end = index + 1 < starts.length ? starts[index + 1].index : body.length;
    jobs.set(start[1], body.slice(start.index, end));
  });
  return jobs;
}

/**
 * True for a job that opens Chromium: the e2e tests (also behind a prefix such as the `firefox`
 * shard's `xvfb-run -a`), a template smoke test that runs a Game, or the Art Review sheet (M21
 * §17.3; the `--merge` job only reads the parts).
 */
function opensChromium(job: string): boolean {
  return /run: [^\n]*deno task e2e\s*$/m.test(job) ||
    /template:smoke[^\n]*--mode run/.test(job) ||
    /deno task art:sheet(?! --merge)/.test(job);
}

Deno.test("every CI and release job that opens Chromium uses the cached Playwright install", async () => {
  let users = 0;
  for (const path of WORKFLOWS) {
    const workflow = await Deno.readTextFile(new URL(path, ROOT));
    assert(!/run: deno task e2e:install/.test(workflow), `${path} runs e2e:install uncached`);
    const jobs = jobsOf(workflow);
    assert(jobs.size > 0, `${path} has jobs`);
    for (const [id, job] of jobs) {
      const uses = job.includes("uses: ./.github/actions/install-playwright");
      assertEquals(uses, opensChromium(job), `${path} job ${id}`);
      if (uses) users++;
    }
  }
  // ci.yml: the e2e shards, the template jobs and the Art Review sheet; release.yml: both
  // template smoke jobs.
  assertEquals(users, 5);
});

Deno.test("the action runs e2e:install with a cache keyed on the Playwright version and runner image", async () => {
  const action = await Deno.readTextFile(new URL(ACTION, ROOT));
  assert(action.includes("deno task e2e:install"), "runs the e2e:install task");
  assert(action.includes(".imports.playwright"), "reads the version from the import map");
  assert(action.includes("ImageVersion"), "keys on the runner image");
  assert(action.includes("~/.cache/ms-playwright"), "caches the browsers");
  assert(action.includes("Dir::Cache::Archives"), "caches the apt packages");

  // The action reads deno.json with JSON.parse: it stays plain JSON, and e2e:install installs the
  // browsers of the import map's Playwright version.
  const denoJson = JSON.parse(await Deno.readTextFile(new URL("deno.json", ROOT)));
  const specifier: string = denoJson.imports.playwright;
  assert(/^npm:playwright@\d+\.\d+\.\d+$/.test(specifier), specifier);
  assertEquals(
    denoJson.tasks["e2e:install"].command,
    `deno run -A ${specifier} install --with-deps chromium`,
  );
});
