import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

import {
  compareIds,
  idsByVerdict,
  reconcile,
  ReconcileInputError,
  sameClassifications,
  type DestinationRecord,
  type SourceRecord,
} from "../src/reconcile.ts";

const AS_OF = Date.parse("2026-12-20T10:00:00Z");
const MIN = 60_000;
const at = (minutesBeforeAsOf: number) => new Date(AS_OF - minutesBeforeAsOf * MIN).toISOString();
const options = { asOfMs: AS_OF, allowedDelayMs: 15 * MIN };

describe("reconcile", () => {
  it("classifies one record per ID as clean", () => {
    const result = reconcile([{ id: "01", submittedAt: at(60) }], [{ id: "01" }], options);
    assert.deepEqual(idsByVerdict(result).clean, ["01"]);
    assert.equal(result.counts.clean, 1);
  });

  it("classifies two or more destination records as duplicate", () => {
    const result = reconcile([{ id: "04", submittedAt: at(60) }], [{ id: "04" }, { id: "04" }, { id: "04" }], options);
    assert.equal(result.classifications[0]?.verdict, "duplicate");
    assert.equal(result.classifications[0]?.destinationCount, 3);
  });

  it("treats a duplicate inside the delay window as duplicate, not pending", () => {
    const result = reconcile([{ id: "09", submittedAt: at(1) }], [{ id: "09" }, { id: "09" }], options);
    assert.equal(result.classifications[0]?.verdict, "duplicate");
  });

  it("classifies an absent lead inside the window as pending", () => {
    const result = reconcile([{ id: "09", submittedAt: at(6) }], [], options);
    assert.equal(result.classifications[0]?.verdict, "pending");
    assert.equal(result.classifications[0]?.ageMs, 6 * MIN);
  });

  it("counts a lead exactly at the window edge as pending (window is inclusive)", () => {
    const result = reconcile([{ id: "09", submittedAt: at(15) }], [], options);
    assert.equal(result.classifications[0]?.verdict, "pending");
  });

  it("classifies an absent lead one millisecond past the window as missing", () => {
    const submittedAt = new Date(AS_OF - 15 * MIN - 1).toISOString();
    const result = reconcile([{ id: "07", submittedAt }], [], options);
    assert.equal(result.classifications[0]?.verdict, "missing");
  });

  it("flags destination records with no source as unexpected", () => {
    const result = reconcile([], [{ id: "99" }], options);
    assert.deepEqual(result.classifications, [{ id: "99", verdict: "unexpected", sourceCount: 0, destinationCount: 1 }]);
  });

  it("rejects a repeated source ID instead of guessing", () => {
    const source: SourceRecord[] = [
      { id: "01", submittedAt: at(5) },
      { id: "01", submittedAt: at(4) },
    ];
    assert.throws(() => reconcile(source, [], options), ReconcileInputError);
  });

  it("rejects a submission time after asOf", () => {
    assert.throws(() => reconcile([{ id: "01", submittedAt: at(-1) }], [], options), /after asOf/);
  });

  it("rejects a negative delay window", () => {
    assert.throws(() => reconcile([], [], { asOfMs: AS_OF, allowedDelayMs: -1 }), ReconcileInputError);
  });

  it("returns an empty result for empty inputs", () => {
    const result = reconcile([], [], options);
    assert.equal(result.classifications.length, 0);
    assert.deepEqual(result.counts, { clean: 0, missing: 0, duplicate: 0, pending: 0, unexpected: 0 });
  });

  it("sorts output by ID regardless of input order", () => {
    const source: SourceRecord[] = ["10", "2", "1"].map((id) => ({ id, submittedAt: at(60) }));
    const destination: DestinationRecord[] = [{ id: "2" }, { id: "10" }, { id: "1" }];
    const result = reconcile(source, destination, options);
    assert.deepEqual(
      result.classifications.map((c) => c.id),
      ["1", "2", "10"],
    );
  });

  it("compares results field by field", () => {
    const a = reconcile([{ id: "01", submittedAt: at(60) }], [{ id: "01" }], options);
    const b = reconcile([{ id: "01", submittedAt: at(60) }], [{ id: "01" }, { id: "01" }], options);
    assert.equal(sameClassifications(a, a), true);
    assert.equal(sameClassifications(a, b), false);
  });
});

describe("compareIds", () => {
  it("orders numeric parts by value", () => {
    assert.deepEqual(["lead-10", "lead-9", "lead-1"].sort(compareIds), ["lead-1", "lead-9", "lead-10"]);
  });

  it("keeps zero-padded IDs in natural order", () => {
    assert.deepEqual(["10", "01", "09"].sort(compareIds), ["01", "09", "10"]);
  });

  it("gives a stable order to IDs the collator treats as equal", () => {
    assert.notEqual(compareIds("01", "1"), 0);
  });
});
