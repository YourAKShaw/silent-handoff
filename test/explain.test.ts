import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

import { compareWithExpected, detail, formatDuration, VERDICT_MEANING, VERDICT_ORDER } from "../src/explain.ts";
import { reconcile, VERDICTS, type Verdict } from "../src/reconcile.ts";

const AS_OF = Date.parse("2026-12-20T10:00:00Z");
const options = { asOfMs: AS_OF, allowedDelayMs: 15 * 60_000 };

describe("formatDuration", () => {
  it("uses the largest sensible unit", () => {
    assert.equal(formatDuration(45_000), "45 s");
    assert.equal(formatDuration(6 * 60_000), "6 min");
    assert.equal(formatDuration(60 * 60_000), "1 h");
    assert.equal(formatDuration(70 * 60_000), "1 h 10 min");
    assert.equal(formatDuration(51 * 3_600_000), "2 d 3 h");
  });
});

describe("wording", () => {
  it("explains every verdict and orders every verdict once", () => {
    for (const v of VERDICTS) assert.ok(VERDICT_MEANING[v].business.length > 20);
    assert.deepEqual([...VERDICT_ORDER].sort(), [...VERDICTS].sort());
  });

  it("gives evidence for each kind of classification", () => {
    const result = reconcile(
      [
        { id: "07", submittedAt: "2026-12-20T09:10:00Z" },
        { id: "09", submittedAt: "2026-12-20T09:54:00Z" },
        { id: "04", submittedAt: "2026-12-20T08:31:00Z" },
      ],
      [{ id: "04" }, { id: "04" }, { id: "99" }],
      options,
    );
    const lines = Object.fromEntries(result.classifications.map((c) => [c.id, detail(c, options.allowedDelayMs)]));
    assert.equal(lines["04"], "In the CRM 2 times");
    assert.equal(lines["07"], "Not in the CRM after 50 min (window 15 min)");
    assert.equal(lines["09"], "Not in the CRM yet, 6 min in (window 15 min)");
    assert.equal(lines["99"], "In the CRM once, no form submission");
  });
});

describe("compareWithExpected", () => {
  const result = reconcile([{ id: "01", submittedAt: "2026-12-20T08:00:00Z" }], [{ id: "01" }], options);

  it("passes when every ID matches", () => {
    const comparison = compareWithExpected(result, new Map<string, Verdict>([["01", "clean"]]));
    assert.equal(comparison.pass, true);
    assert.equal(comparison.matched, 1);
  });

  it("fails on a wrong verdict, an unseen ID or an unlisted ID", () => {
    assert.equal(compareWithExpected(result, new Map<string, Verdict>([["01", "missing"]])).pass, false);
    const extra = compareWithExpected(result, new Map<string, Verdict>([["01", "clean"], ["02", "clean"]]));
    assert.equal(extra.pass, false);
    assert.equal(extra.rows.find((r) => r.id === "02")?.observed, undefined);
    assert.equal(compareWithExpected(result, new Map()).pass, false);
  });
});
