import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { EXIT, main, type Io } from "../src/cli.ts";
import { shellQuote } from "../src/render/terminal.ts";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const FIXTURE_DIR = fileURLToPath(new URL("../fixtures/silent-handoff/", import.meta.url));

function capture(): Io & { stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return { stdout, stderr, out: (l) => stdout.push(l), err: (l) => stderr.push(l), env: {}, isTty: false };
}

describe("cli demo", () => {
  it("passes on the bundled scenario and prints the seed to replay", async () => {
    const io = capture();
    assert.equal(await main(["demo", "--seed", "7"], io), EXIT.pass);
    const text = io.stdout.join("\n");
    assert.match(text, /both inputs shuffled \(seed 7\)/);
    assert.match(text, /--seed 7/);
    assert.equal(text.includes("\u001b["), false);
  });

  it("prints a replay command that includes a custom scenario", async () => {
    const io = capture();
    const scenario = join(FIXTURE_DIR, "scenario.json");
    assert.equal(await main(["demo", "--scenario", scenario, "--seed", "9"], io), EXIT.pass);
    assert.ok(io.stdout.join("\n").includes(`--scenario ${shellQuote(scenario)} --seed 9`));
  });

  it("picks a random seed when none is given", async () => {
    const io = capture();
    assert.equal(await main(["demo"], io), EXIT.pass);
    assert.match(io.stdout.join("\n"), /shuffled \(seed \d+\)/);
  });

  it("rejects a bad seed or pace as a usage error", async () => {
    assert.equal(await main(["demo", "--seed", "-3"], capture()), EXIT.usage);
    assert.equal(await main(["demo", "--pace", "fast"], capture()), EXIT.usage);
    assert.equal(await main(["demo", "--bogus"], capture()), EXIT.usage);
  });
});

describe("cli reconcile", () => {
  it("passes a scenario whose expectations match", async () => {
    const io = capture();
    assert.equal(await main(["reconcile", "--scenario", join(FIXTURE_DIR, "scenario.json")], io), EXIT.pass);
    assert.match(io.stdout.join("\n"), /10\/10 match expected/);
  });

  it("fails raw exports that contain silent failures, and explains them", async () => {
    const io = capture();
    const code = await main(
      ["reconcile", "--source", join(FIXTURE_DIR, "source.json"), "--destination", join(FIXTURE_DIR, "destination.json"), "--as-of", "2026-12-20T10:00:00Z", "--window", "15m"],
      io,
    );
    assert.equal(code, EXIT.fail);
    assert.match(io.stdout.join("\n"), /2 of 10 leads failed silently/);
  });

  it("emits JSON for scripts", async () => {
    const io = capture();
    await main(["reconcile", "--scenario", join(FIXTURE_DIR, "scenario.json"), "--json"], io);
    const parsed = JSON.parse(io.stdout.join("\n")) as { pass: boolean; counts: Record<string, number> };
    assert.equal(parsed.pass, true);
    assert.deepEqual(parsed.counts, { clean: 7, missing: 1, duplicate: 1, pending: 1, unexpected: 0 });
  });

  it("passes clean exports when no expectations are given", async () => {
    const dir = await mkdtemp(join(tmpdir(), "silent-handoff-"));
    await writeFile(join(dir, "s.json"), JSON.stringify([{ id: "a", submittedAt: "2026-12-20T09:00:00Z" }]));
    await writeFile(join(dir, "d.json"), JSON.stringify([{ id: "a" }]));
    const code = await main(["reconcile", "--source", join(dir, "s.json"), "--destination", join(dir, "d.json"), "--as-of", "2026-12-20T10:00:00Z", "--window", "15m"], capture());
    assert.equal(code, EXIT.pass);
  });

  it("names --window when the delay is malformed", async () => {
    const io = capture();
    const code = await main(["reconcile", "--source", join(FIXTURE_DIR, "source.json"), "--destination", join(FIXTURE_DIR, "destination.json"), "--as-of", "2026-12-20T10:00:00Z", "--window", "soon"], io);
    assert.equal(code, EXIT.usage);
    assert.match(io.stderr.join("\n"), /--window: "soon" must look like 15m/);
  });

  it("names the missing flags", async () => {
    const io = capture();
    assert.equal(await main(["reconcile", "--source", "x.json"], io), EXIT.usage);
    assert.match(io.stderr.join("\n"), /--destination, --as-of, --window/);
  });

  it("reports malformed input as a usage error with the record index", async () => {
    const dir = await mkdtemp(join(tmpdir(), "silent-handoff-"));
    await writeFile(join(dir, "s.json"), JSON.stringify([{ id: "a", submittedAt: "yesterday" }]));
    await writeFile(join(dir, "d.json"), "[]");
    const io = capture();
    const code = await main(["reconcile", "--source", join(dir, "s.json"), "--destination", join(dir, "d.json"), "--as-of", "2026-12-20T10:00:00Z", "--window", "15m"], io);
    assert.equal(code, EXIT.usage);
    assert.match(io.stderr.join("\n"), /s\.json: records\[0\]\.submittedAt/);
  });
});

describe("cli report", () => {
  it("writes the same files that are committed under docs/", async () => {
    const dir = await mkdtemp(join(tmpdir(), "silent-handoff-"));
    const io = capture();
    assert.equal(await main(["report", "--out-dir", dir], io), EXIT.pass);
    for (const name of ["sample-report.md", "sample-report.html"]) {
      const fresh = await readFile(join(dir, name), "utf8");
      const committed = await readFile(new URL(`../docs/${name}`, import.meta.url), "utf8");
      assert.equal(fresh, committed, name);
    }
  });
});

describe("cli process", () => {
  it("exits 0 for the demo and 2 for an unknown command", () => {
    const ok = spawnSync(process.execPath, [CLI, "demo", "--seed", "163", "--no-color"], { encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /PASS/);
    const bad = spawnSync(process.execPath, [CLI, "launch"], { encoding: "utf8" });
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /unknown command "launch"/);
  });

  it("prints help and the version", () => {
    assert.match(spawnSync(process.execPath, [CLI, "--help"], { encoding: "utf8" }).stdout, /Exit codes/);
    assert.match(spawnSync(process.execPath, [CLI, "--version"], { encoding: "utf8" }).stdout, /^\d+\.\d+\.\d+/);
  });
});
