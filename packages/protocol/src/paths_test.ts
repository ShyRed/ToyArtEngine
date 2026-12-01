import { assertEquals } from "@std/assert";
import { fromFileUrl, isAbsolute, join, resolve, toFileUrl } from "./paths.ts";

Deno.test("absolute paths: POSIX, Windows drive and UNC", () => {
  assertEquals(isAbsolute("/a/b"), true);
  assertEquals(isAbsolute("C:\\a"), true);
  assertEquals(isAbsolute("C:/a"), true);
  assertEquals(isAbsolute("\\\\server\\a"), true);
  assertEquals(isAbsolute("a/b"), false);
  assertEquals(isAbsolute("../a"), false);
});

Deno.test("file URLs round trip, spaces included", () => {
  assertEquals(toFileUrl("/a b/c.ts").href, "file:///a%20b/c.ts");
  assertEquals(toFileUrl("D:\\x\\y.ts").href, "file:///D:/x/y.ts");
  assertEquals(fromFileUrl(toFileUrl("D:\\x y\\z.ts")), "D:/x y/z.ts");
  assertEquals(fromFileUrl(toFileUrl("/a b/c.ts")), "/a b/c.ts");
});

Deno.test("resolve and join collapse . and ..", () => {
  assertEquals(resolve("/game/client", "../protocol/schema.ts"), "/game/protocol/schema.ts");
  assertEquals(resolve("D:\\game\\client\\", ".\\src"), "D:/game/client/src");
  assertEquals(resolve("/x", "/abs/file"), "/abs/file");
  assertEquals(
    join("/game/client/src", "game_protocol.g.ts"),
    "/game/client/src/game_protocol.g.ts",
  );
  assertEquals(join("/game/out/file.ts", ".."), "/game/out/");
});
