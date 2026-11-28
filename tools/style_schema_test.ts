import { assert, assertEquals } from "@std/assert";
import { STYLE_SCHEMA_OUTPUT, styleSchemaText } from "./style_schema.ts";

Deno.test("the committed Style Preset JSON Schema is current (codegen:check)", async () => {
  const committed = await Deno.readTextFile(new URL(`../${STYLE_SCHEMA_OUTPUT}`, import.meta.url));
  assertEquals(committed.replaceAll("\r\n", "\n"), styleSchemaText());
});

Deno.test("the schema requires every section and documents units", () => {
  const schema = JSON.parse(styleSchemaText());
  assertEquals(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  for (const section of ["palette", "lighting", "materials", "sky", "fog", "parallax"]) {
    assert(schema.required.includes(section), section);
  }
  const fov = schema.properties.camera.properties.fovDeg;
  assertEquals([fov.minimum, fov.maximum], [1, 120]);
  assert(String(fov.description).includes("Unit: deg"));
  assertEquals(schema.properties.post.properties.dof.oneOf.length, 3);
});
