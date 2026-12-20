import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { runDemo } from "../src/demo.ts";
import { loadScenario } from "../src/input.ts";
import { formatReportTime, renderHtml, renderMarkdown, REPORT_SEED } from "../src/render/report.ts";

const FIXTURE = fileURLToPath(new URL("../fixtures/silent-handoff/scenario.json", import.meta.url));
const VERSION = (JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;

describe("formatReportTime", () => {
  it("formats in UTC without depending on the machine's locale", () => {
    assert.equal(formatReportTime(Date.parse("2026-12-20T10:00:00Z")), "20 Dec 2026, 10:00 UTC");
    assert.equal(formatReportTime(Date.parse("2027-01-05T04:07:00+05:30")), "4 Jan 2027, 22:37 UTC");
  });
});

describe("sample report", () => {
  it("matches the committed docs/sample-report.md (run `npm run report` after changing wording)", async () => {
    const outcome = runDemo(await loadScenario(FIXTURE), REPORT_SEED);
    const committed = await readFile(new URL("../docs/sample-report.md", import.meta.url), "utf8");
    assert.equal(renderMarkdown(outcome, VERSION), committed);
  });

  it("matches the committed docs/sample-report.html", async () => {
    const outcome = runDemo(await loadScenario(FIXTURE), REPORT_SEED);
    const committed = await readFile(new URL("../docs/sample-report.html", import.meta.url), "utf8");
    assert.equal(renderHtml(outcome, VERSION), committed);
  });

  it("escapes scenario text in the HTML", async () => {
    const scenario = await loadScenario(FIXTURE);
    const html = renderHtml(runDemo({ ...scenario, name: '<script>alert("x")</script>' }, REPORT_SEED), VERSION);
    assert.equal(html.includes("<script>"), false);
    assert.match(html, /&lt;script&gt;/);
  });

  it("is labelled as synthetic and says what each verdict means", async () => {
    const md = renderMarkdown(runDemo(await loadScenario(FIXTURE), REPORT_SEED), VERSION);
    assert.match(md, /Synthetic demonstration data/);
    for (const label of ["Missing (07)", "Duplicate (04)", "Pending (09)", "Clean (01, 02, 03, 05, 06, 08, 10)"]) {
      assert.ok(md.includes(label), label);
    }
  });

  it("states a failure plainly when expectations are not met", async () => {
    const scenario = await loadScenario(FIXTURE);
    const wrong = new Map(scenario.expected);
    wrong.set("09", "missing");
    const md = renderMarkdown(runDemo({ ...scenario, expected: wrong }, REPORT_SEED), VERSION);
    assert.match(md, /## Result: FAIL/);
    assert.match(md, /\| 09 \| missing \| pending \| \*\*NO\*\* \|/);
  });
});
