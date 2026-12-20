import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { runDemo } from "../src/demo.ts";
import { loadScenario } from "../src/input.ts";
import { reconcile } from "../src/reconcile.ts";
import { painter, renderDemo, replayCommand, shellQuote, shouldColor, summarySentence } from "../src/render/terminal.ts";

const FIXTURE = fileURLToPath(new URL("../fixtures/silent-handoff/scenario.json", import.meta.url));
const ESC = "\u001b[";

describe("shouldColor", () => {
  it("lets the flag win, then NO_COLOR, then FORCE_COLOR, then the terminal", () => {
    assert.equal(shouldColor(false, { FORCE_COLOR: "1" }, true), false);
    assert.equal(shouldColor(true, { NO_COLOR: "1" }, false), true);
    assert.equal(shouldColor(undefined, { NO_COLOR: "1" }, true), false);
    assert.equal(shouldColor(undefined, { FORCE_COLOR: "1" }, false), true);
    assert.equal(shouldColor(undefined, { FORCE_COLOR: "0" }, false), false);
    assert.equal(shouldColor(undefined, { FORCE_COLOR: "0" }, true), false);
    assert.equal(shouldColor(undefined, { FORCE_COLOR: "" }, false), true);
    assert.equal(shouldColor(undefined, {}, true), true);
    assert.equal(shouldColor(undefined, {}, false), false);
  });
});

describe("renderDemo", () => {
  it("writes plain text with no escape codes when color is off", async () => {
    const text = renderDemo(runDemo(await loadScenario(FIXTURE), 163), painter(false)).join("\n");
    assert.equal(text.includes(ESC), false);
    assert.match(text, /10\/10 match expected/);
    assert.match(text, /✔ PASS {3}Order independence/);
    assert.match(text, /MISSING {2}07/);
    assert.match(text, /npm run demo -- --seed 163/);
  });

  it("adds color codes only when asked", async () => {
    const text = renderDemo(runDemo(await loadScenario(FIXTURE), 163), painter(true)).join("\n");
    assert.equal(text.includes(ESC), true);
  });

  it("states every result in words, not color alone", async () => {
    const scenario = await loadScenario(FIXTURE);
    const wrong = new Map(scenario.expected);
    wrong.set("07", "clean");
    const text = renderDemo(runDemo({ ...scenario, expected: wrong }, 1), painter(false)).join("\n");
    assert.match(text, /MISMATCH/);
    assert.match(text, /✖ FAIL/);
  });

  it("keeps lines within a recordable width", async () => {
    const lines = renderDemo(runDemo(await loadScenario(FIXTURE), 163), painter(false));
    for (const line of lines) assert.ok([...line].length <= 100, `too wide: ${line}`);
  });
});

describe("replayCommand", () => {
  it("replays the bundled scenario with just the seed", () => {
    assert.equal(replayCommand(7), "npm run demo -- --seed 7");
  });

  it("carries a custom scenario, quoted for the shell", () => {
    assert.equal(replayCommand(7, "fixtures/custom.json"), "npm run demo -- --scenario fixtures/custom.json --seed 7");
    assert.equal(replayCommand(7, "my files/it's.json"), "npm run demo -- --scenario 'my files/it'\\''s.json' --seed 7");
    assert.equal(shellQuote("$(rm -rf ~)"), "'$(rm -rf ~)'");
  });
});

describe("summarySentence", () => {
  const asOfMs = Date.parse("2026-12-20T10:00:00Z");
  it("reports a clean run plainly", () => {
    const result = reconcile([{ id: "1", submittedAt: "2026-12-20T09:00:00Z" }], [{ id: "1" }], { asOfMs, allowedDelayMs: 0 });
    assert.equal(summarySentence(result), "No lead failed silently out of 1.");
  });

  it("mentions unexpected CRM records", () => {
    const result = reconcile([], [{ id: "x" }, { id: "y" }], { asOfMs, allowedDelayMs: 0 });
    assert.match(summarySentence(result), /2 CRM records with no form submission/);
  });

  it("counts repeated unexpected records, not just distinct IDs", () => {
    const result = reconcile([], [{ id: "x" }, { id: "x" }], { asOfMs, allowedDelayMs: 0 });
    assert.match(summarySentence(result), /2 CRM records with no form submission/);
  });
});
