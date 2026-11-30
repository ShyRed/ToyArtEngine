import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { checkDeno, checkDotnet, parseDotnetSdks, runDoctor } from "./doctor.ts";
import { DENO_INSTALL_URL, DOTNET_INSTALL_URL } from "./toolchain_errors.ts";
import { MINIMUM_DENO_VERSION, MINIMUM_DOTNET_SDK_VERSION } from "./versions.ts";

const SDK_LIST = [
  "10.0.300 [C:\\Program Files\\dotnet\\sdk]",
  "11.0.100 [C:\\Program Files\\dotnet\\sdk]",
  "11.0.200-preview.1.26101.1 [C:\\Program Files\\dotnet\\sdk]",
  "",
].join("\r\n");

Deno.test("parseDotnetSdks reads the versions of dotnet --list-sdks", () => {
  assertEquals(parseDotnetSdks(SDK_LIST), [
    "10.0.300",
    "11.0.100",
    "11.0.200-preview.1.26101.1",
  ]);
  assertEquals(parseDotnetSdks(""), []);
});

Deno.test("the Deno check passes at the minimum and fails below it with TAE9702", () => {
  assert(checkDeno(MINIMUM_DENO_VERSION).ok);
  assert(checkDeno("3.0.0").ok);
  const old = checkDeno("2.0.0");
  assert(!old.ok);
  assertStringIncludes(old.line, "TAE9702");
  assertStringIncludes(old.line, "2.0.0");
  assertStringIncludes(old.line, MINIMUM_DENO_VERSION);
  assertStringIncludes(old.line, "deno upgrade");
  assertStringIncludes(old.line, DENO_INSTALL_URL);
});

Deno.test("the .NET check names the newest SDK that is new enough", async () => {
  const check = await checkDotnet({
    denoVersion: "",
    listDotnetSdks: () => Promise.resolve(SDK_LIST),
  });
  assert(check.ok);
  assertStringIncludes(check.line, "11.0.200-preview.1.26101.1");
});

Deno.test("a missing dotnet fails with TAE9703, the minimum and the install URL", async () => {
  const check = await checkDotnet({ denoVersion: "", listDotnetSdks: () => Promise.resolve(null) });
  assert(!check.ok);
  assertStringIncludes(check.line, "TAE9703");
  assertStringIncludes(check.line, MINIMUM_DOTNET_SDK_VERSION);
  assertStringIncludes(check.line, DOTNET_INSTALL_URL);
});

Deno.test("only old SDKs fail with TAE9703 listing them", async () => {
  const check = await checkDotnet({
    denoVersion: "",
    listDotnetSdks: () => Promise.resolve("9.0.100 [/usr/share/dotnet/sdk]\n10.0.300 [/x]\n"),
  });
  assert(!check.ok);
  assertStringIncludes(check.line, "9.0.100, 10.0.300");
});

Deno.test("runDoctor runs one check per tool", async () => {
  const checks = await runDoctor({
    denoVersion: MINIMUM_DENO_VERSION,
    listDotnetSdks: () => Promise.resolve(SDK_LIST),
  });
  assertEquals(checks.map(({ name, ok }) => [name, ok]), [["Deno", true], [".NET SDK", true]]);
});
