import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { loadScenario } from "../src/input.ts";
import { reconcile, sameClassifications } from "../src/reconcile.ts";
import { mulberry32, parseSeed, shuffled } from "../src/shuffle.ts";

const FIXTURE = fileURLToPath(new URL("../fixtures/silent-handoff/scenario.json", import.meta.url));

describe("shuffled", () => {
  it("returns a permutation and leaves the input untouched", () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const out = shuffled(input, mulberry32(7));
    assert.deepEqual(input, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual([...out].sort((a, b) => a - b), input);
  });

  it("is repeatable for the same seed", () => {
    const input = ["a", "b", "c", "d", "e", "f"];
    assert.deepEqual(shuffled(input, mulberry32(42)), shuffled(input, mulberry32(42)));
  });

  it("produces different orders for different seeds", () => {
    const input = Array.from({ length: 20 }, (_, i) => i);
    assert.notDeepEqual(shuffled(input, mulberry32(1)), shuffled(input, mulberry32(2)));
  });
});

describe("parseSeed", () => {
  it("accepts whole numbers in the 32-bit range", () => {
    assert.equal(parseSeed("0"), 0);
    assert.equal(parseSeed("4294967295"), 4294967295);
  });

  it("rejects anything else", () => {
    for (const bad of ["-1", "1.5", "abc", "4294967296", ""]) assert.throws(() => parseSeed(bad), RangeError, bad);
  });
});

describe("order independence on the silent-handoff fixture", () => {
  it("gives identical classifications for 500 shuffled orderings", async () => {
    const scenario = await loadScenario(FIXTURE);
    const options = { asOfMs: scenario.asOfMs, allowedDelayMs: scenario.allowedDelayMs };
    const baseline = reconcile(scenario.source, scenario.destination, options);
    for (let seed = 0; seed < 500; seed += 1) {
      const random = mulberry32(seed);
      const result = reconcile(shuffled(scenario.source, random), shuffled(scenario.destination, random), options);
      assert.ok(sameClassifications(baseline, result), `seed ${seed} changed the classification`);
    }
  });
});
