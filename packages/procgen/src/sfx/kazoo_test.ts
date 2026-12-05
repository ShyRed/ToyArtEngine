import { assert, assertEquals } from "@std/assert";
import { KazooVoice } from "./kazoo.ts";
import { StateVariableFilter } from "./filters.ts";

const RATE = 48000;

/** Energy of `samples` in a narrow band around `hz`. */
function bandEnergy(samples: number[], hz: number): number {
  const filter = new StateVariableFilter("bandpass", hz, 8, RATE);
  return samples.reduce((sum, s) => sum + filter.process(s) ** 2, 0);
}

Deno.test("the kazoo voice is deterministic and emphasizes its formant", () => {
  const render = (formant: number) => {
    const voice = new KazooVoice(formant, RATE);
    return Array.from({ length: 9600 }, () => voice.next(200));
  };
  assertEquals(render(1200), render(1200));
  // A 200 Hz buzz has harmonics at 1200 and 2000 Hz; the formant decides which is louder.
  const at1200 = render(1200);
  const at2000 = render(2000);
  assert(bandEnergy(at1200, 1200) > bandEnergy(at2000, 1200) * 2);
  assert(bandEnergy(at2000, 2000) > bandEnergy(at1200, 2000) * 2);
});
