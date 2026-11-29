import { assert, assertEquals } from "@std/assert";
import { FakeUiDocument } from "./fake_dom.ts";

Deno.test("fake DOM: selectors with tags, classes, attributes, :not() and descendants", () => {
  const document = new FakeUiDocument();
  const list = document.createElement("ul");
  list.setAttribute("class", "toy-list menu");
  const enabled = document.createElement("button");
  const disabled = document.createElement("button");
  disabled.setAttribute("disabled", "");
  const stepper = document.createElement("div");
  stepper.setAttribute("data-toy-focusable", "");
  list.append(enabled, disabled, stepper);
  document.body.append(list);
  const items = list.querySelectorAll("button:not([disabled]), [data-toy-focusable]");
  assertEquals(items, [enabled, stepper]);
  assert(enabled.matches("ul.menu button"));
  assert(enabled.matches(".toy-list > button"));
  assertEquals(stepper.closest(".toy-list"), list);
  assertEquals(document.querySelectorAll("[data-toy-focusable]").length, 1);
});

Deno.test("fake DOM: write counters count each kind and Text.data writes", () => {
  const document = new FakeUiDocument();
  const element = document.createElement("div");
  const text = document.createTextNode("a");
  element.append(text);
  text.data = "b";
  element.setAttribute("role", "img");
  element.classList.add("x");
  element.classList.add("x");
  element.style.setProperty("--toy-color-panel", "#ffffff");
  assertEquals(text.writes, 1);
  assertEquals(element.writes.attributes, 1);
  assertEquals(element.writes.classes, 1, "adding a present class writes nothing");
  assertEquals(element.writes.style, 1);
  assertEquals(element.style.getPropertyValue("--toy-color-panel"), "#ffffff");
  assertEquals(element.textContent, "b");
});

Deno.test("fake DOM: focus, removal of the focused node, connection and bubbling events", () => {
  const document = new FakeUiDocument();
  const root = document.createElement("section");
  const button = document.createElement("button");
  root.append(button);
  assertEquals(button.isConnected, false);
  document.body.append(root);
  assert(button.isConnected);
  button.focus({ focusVisible: true });
  assertEquals(document.activeElement, button);
  const seen: string[] = [];
  root.addEventListener("click", (event) => seen.push(event.type));
  button.click();
  assertEquals(seen, ["click"]);
  button.remove();
  assertEquals(document.activeElement, document.body);
  assertEquals(button.tabIndex, 0);
  root.tabIndex = -1;
  assertEquals(root.getAttribute("tabindex"), "-1");
});
