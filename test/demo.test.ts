import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { runDemo } from "../src/demo.ts";
import { loadScenario } from "../src/input.ts";

const FIXTURE = fileURLToPath(new URL("../fixtures/silent-handoff/scenario.json", import.meta.url));

describe("runDemo on the silent-handoff fixture", () => {
  it("returns missing 07, duplicate 04, pending 09 and seven clean IDs in both runs", async () => {
    const outcome = runDemo(await loadScenario(FIXTURE), 163);
    for (const run of outcome.runs) {
      assert.deepEqual(run.result.counts, { clean: 7, missing: 1, duplicate: 1, pending: 1, unexpected: 0 });
      assert.equal(run.comparison?.pass, true);
    }
    assert.equal(outcome.orderIndependent, true);
    assert.equal(outcome.pass, true);
  });

  it("really shuffles the second run", async () => {
    const scenario = await loadScenario(FIXTURE);
    const outcome = runDemo(scenario, 163);
    assert.notDeepEqual(outcome.runs[1].source.map((r) => r.id), scenario.source.map((r) => r.id));
  });

  it("fails when the scenario expects the wrong answer", async () => {
    const scenario = await loadScenario(FIXTURE);
    const wrong = new Map(scenario.expected);
    wrong.set("07", "clean");
    const outcome = runDemo({ ...scenario, expected: wrong }, 1);
    assert.equal(outcome.orderIndependent, true);
    assert.equal(outcome.pass, false);
  });
});
