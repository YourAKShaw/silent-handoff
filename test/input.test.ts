import { strict as assert } from "node:assert";
import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  InputError,
  loadScenario,
  MAX_FILE_BYTES,
  parseDestinationRecords,
  parseDuration,
  parseSourceRecords,
  parseTimestamp,
  readJsonFile,
} from "../src/input.ts";

const FIXTURE = fileURLToPath(new URL("../fixtures/silent-handoff/scenario.json", import.meta.url));

describe("parseDuration", () => {
  it("parses each unit", () => {
    assert.equal(parseDuration("500ms"), 500);
    assert.equal(parseDuration("90s"), 90_000);
    assert.equal(parseDuration("15m"), 900_000);
    assert.equal(parseDuration("2h"), 7_200_000);
    assert.equal(parseDuration("1d"), 86_400_000);
  });

  it("rejects malformed and oversized values", () => {
    for (const bad of ["", "15", "m", "-5m", "1.5h", "15 minutes", "31d"]) {
      assert.throws(() => parseDuration(bad), InputError, bad);
    }
  });
});

describe("parseTimestamp", () => {
  it("accepts UTC and offset times", () => {
    assert.equal(parseTimestamp("2026-12-20T10:00:00Z", "t"), Date.parse("2026-12-20T10:00:00Z"));
    assert.equal(parseTimestamp("2026-12-20T15:30:00+05:30", "t"), Date.parse("2026-12-20T10:00:00Z"));
  });

  it("rejects times without a zone, which would depend on the machine's clock", () => {
    assert.throws(() => parseTimestamp("2026-12-20T10:00:00", "t"), /zone/);
    assert.throws(() => parseTimestamp("20/12/2026", "t"), InputError);
    assert.throws(() => parseTimestamp("2026-13-45T99:00:00Z", "t"), InputError);
  });

  it("rejects dates and times that do not exist instead of rolling them over", () => {
    for (const bad of ["2026-02-30T09:54:00Z", "2027-02-29T00:00:00Z", "2026-04-31T00:00:00Z", "2026-12-20T24:00:00Z", "2026-12-20T10:60:00Z", "2026-12-20T10:00:60Z", "2026-00-10T10:00:00Z"]) {
      assert.throws(() => parseTimestamp(bad, "t"), InputError, bad);
    }
  });

  it("accepts real edge dates, including leap days", () => {
    assert.equal(parseTimestamp("2028-02-29T23:59:59Z", "t"), Date.parse("2028-02-29T23:59:59Z"));
    assert.equal(parseTimestamp("2026-12-31T00:00Z", "t"), Date.parse("2026-12-31T00:00:00Z"));
    assert.equal(parseTimestamp("0000-02-29T12:00:00Z", "t"), Date.parse("0000-02-29T12:00:00Z"));
    assert.equal(parseTimestamp("2000-02-29T12:00:00Z", "t"), Date.parse("2000-02-29T12:00:00Z"));
    assert.throws(() => parseTimestamp("1900-02-29T12:00:00Z", "t"), InputError);
  });
});

describe("parseSourceRecords", () => {
  it("accepts a bare array or a records wrapper", () => {
    const record = { id: "01", submittedAt: "2026-12-20T08:05:00Z" };
    assert.deepEqual(parseSourceRecords([record]), [record]);
    assert.deepEqual(parseSourceRecords({ records: [record] }), [record]);
  });

  it("drops unknown fields so nothing extra flows downstream", () => {
    const parsed = parseSourceRecords([{ id: "01", submittedAt: "2026-12-20T08:05:00Z", email: "x@example.com" }]);
    assert.deepEqual(parsed, [{ id: "01", submittedAt: "2026-12-20T08:05:00Z" }]);
  });

  it("reports every problem with its record index", () => {
    try {
      parseSourceRecords([{ id: "" }, "nope", { id: "ok", submittedAt: "yesterday" }]);
      assert.fail("expected an InputError");
    } catch (error) {
      assert.ok(error instanceof InputError);
      assert.equal(error.problems.length, 4);
      assert.match(error.problems.join("\n"), /records\[0\]\.id/);
      assert.match(error.problems.join("\n"), /records\[1\]: must be an object/);
      assert.match(error.problems.join("\n"), /records\[2\]\.submittedAt/);
    }
  });

  it("rejects a document that is not a list of records", () => {
    assert.throws(() => parseSourceRecords({ rows: [] }), /expected an array/);
    assert.throws(() => parseSourceRecords(null), InputError);
  });
});

describe("parseDestinationRecords", () => {
  it("treats receivedAt as optional", () => {
    assert.deepEqual(parseDestinationRecords([{ id: "01" }]), [{ id: "01" }]);
  });

  it("validates receivedAt when present", () => {
    assert.throws(() => parseDestinationRecords([{ id: "01", receivedAt: 5 }]), InputError);
  });
});

describe("readJsonFile", () => {
  it("names the file when JSON is malformed or missing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "silent-handoff-"));
    const bad = join(dir, "bad.json");
    await writeFile(bad, "{ not json");
    await assert.rejects(readJsonFile(bad), (error: unknown) => error instanceof InputError && error.message.includes("bad.json"));
    await assert.rejects(readJsonFile(join(dir, "absent.json")), /not found/);
  });

  it("rejects a directory as a usage error instead of crashing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "silent-handoff-"));
    await assert.rejects(readJsonFile(dir), (error: unknown) => error instanceof InputError && error.message.includes("not a regular file"));
  });

  it("never echoes file contents when JSON is malformed", async () => {
    const dir = await mkdtemp(join(tmpdir(), "silent-handoff-"));
    const bad = join(dir, "leak.json");
    await writeFile(bad, '{ "email": "private@example.com" oops }');
    await assert.rejects(readJsonFile(bad), (error: unknown) => error instanceof InputError && !error.message.includes("private@example.com") && error.message.endsWith("not valid JSON"));
  });

  it("refuses files over the size limit before parsing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "silent-handoff-"));
    const big = join(dir, "big.json");
    await writeFile(big, Buffer.alloc(MAX_FILE_BYTES + 1, 0x20));
    await assert.rejects(readJsonFile(big), /exceeds the/);
  });
});

describe("loadScenario", () => {
  it("loads the bundled synthetic fixture", async () => {
    const scenario = await loadScenario(FIXTURE);
    assert.equal(scenario.source.length, 10);
    assert.equal(scenario.destination.length, 9);
    assert.equal(scenario.allowedDelayMs, 15 * 60_000);
    assert.equal(scenario.expected?.get("07"), "missing");
    assert.equal(scenario.expected?.size, 10);
  });

  it("names the scenario and data files in every problem", async () => {
    const dir = await mkdtemp(join(tmpdir(), "silent-handoff-"));
    await writeFile(join(dir, "form.json"), JSON.stringify([{ id: "01", submittedAt: "noon" }]));
    await writeFile(join(dir, "crm.json"), "[]");
    const scenario = join(dir, "scenario.json");
    await writeFile(scenario, JSON.stringify({ source: "form.json", destination: "crm.json", asOf: "2026-12-20T10:00:00Z", allowedDelay: "15m" }));
    await assert.rejects(loadScenario(scenario), (error: unknown) => error instanceof InputError && error.message.includes(`${join(dir, "form.json")}: records[0].submittedAt`));
    await writeFile(scenario, "{}");
    await assert.rejects(loadScenario(scenario), (error: unknown) => error instanceof InputError && error.problems.every((p) => p.startsWith(`${scenario}: `)));
    await writeFile(join(dir, "form.json"), "[]");
    await writeFile(scenario, JSON.stringify({ source: "form.json", destination: "crm.json", asOf: "2026-12-20T10:00:00Z", allowedDelay: "soon" }));
    await assert.rejects(loadScenario(scenario), (error: unknown) => error instanceof InputError && error.message.startsWith(`${scenario}: allowedDelay: "soon"`));
  });

  it("rejects scenario text that could rewrite the terminal", async () => {
    const dir = await mkdtemp(join(tmpdir(), "silent-handoff-"));
    await writeFile(join(dir, "s.json"), "[]");
    await writeFile(join(dir, "d.json"), "[]");
    const scenario = join(dir, "scenario.json");
    const base = { source: "s.json", destination: "d.json", asOf: "2026-12-20T10:00:00Z", allowedDelay: "15m" };
    await writeFile(scenario, JSON.stringify({ ...base, name: "PASS\u001b[2K\rFAKE" }));
    await assert.rejects(loadScenario(scenario), /name: must be 1-120 printable characters/);
    await writeFile(scenario, JSON.stringify({ ...base, name: "ok\u202eevil" }));
    await assert.rejects(loadScenario(scenario), /name: must be/);
    await writeFile(scenario, JSON.stringify({ ...base, expected: { clean: ["01\u001b[31m"] } }));
    await assert.rejects(loadScenario(scenario), (error: unknown) => error instanceof InputError && /expected\.clean: IDs must be/.test(error.message) && !error.message.includes("\u001b"));
  });

  it("keeps scenario inputs inside the scenario's folder", async () => {
    const outer = await mkdtemp(join(tmpdir(), "silent-handoff-"));
    const dir = join(outer, "scenario");
    await mkdir(dir);
    await writeFile(join(outer, "secret.json"), "[]");
    await writeFile(join(dir, "d.json"), "[]");
    await symlink(join(outer, "secret.json"), join(dir, "link.json"));
    const scenario = join(dir, "scenario.json");
    const base = { destination: "d.json", asOf: "2026-12-20T10:00:00Z", allowedDelay: "15m" };
    for (const source of ["../secret.json", join(outer, "secret.json"), "link.json"]) {
      await writeFile(scenario, JSON.stringify({ ...base, source }));
      await assert.rejects(loadScenario(scenario), /source: must be a file inside the scenario's folder/, source);
    }
  });

  it("rejects an ID listed under two expected verdicts", async () => {
    const dir = await mkdtemp(join(tmpdir(), "silent-handoff-"));
    await writeFile(join(dir, "s.json"), "[]");
    await writeFile(join(dir, "d.json"), "[]");
    const scenario = join(dir, "scenario.json");
    await writeFile(
      scenario,
      JSON.stringify({ source: "s.json", destination: "d.json", asOf: "2026-12-20T10:00:00Z", allowedDelay: "15m", expected: { clean: ["01"], missing: ["01"] } }),
    );
    await assert.rejects(loadScenario(scenario), /two verdicts/);
  });

  it("lists every missing required field at once", async () => {
    const dir = await mkdtemp(join(tmpdir(), "silent-handoff-"));
    const scenario = join(dir, "scenario.json");
    await writeFile(scenario, "{}");
    await assert.rejects(loadScenario(scenario), (error: unknown) => error instanceof InputError && error.problems.length === 4);
  });
});
