#!/usr/bin/env node
/**
 * Command-line entry point.
 *
 * Exit codes: 0 = pass, 1 = check failed (problems found or expectations not
 * met), 2 = usage or input error.
 */

import { randomInt } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { runDemo } from "./demo.ts";
import { compareWithExpected } from "./explain.ts";
import {
  InputError,
  loadScenario,
  parseDestinationRecords,
  parseDuration,
  parseSourceRecords,
  parseTimestamp,
  readJsonFile,
  type Scenario,
} from "./input.ts";
import { reconcile, ReconcileInputError } from "./reconcile.ts";
import { painter, renderDemo, renderRun, shouldColor, summarySentence, type Painter } from "./render/terminal.ts";
import { parseSeed } from "./shuffle.ts";

export const EXIT = { pass: 0, fail: 1, usage: 2 } as const;

export const DEFAULT_SCENARIO = fileURLToPath(new URL("../fixtures/silent-handoff/scenario.json", import.meta.url));

const HELP = `silent-handoff: find leads that silently fail between a web form and a CRM.

Usage
  node src/cli.ts demo [--scenario <file>] [--seed <n>] [--pace <ms>] [--color | --no-color]
      Run the synthetic scenario twice (as exported, then with both inputs
      shuffled) and show expected vs observed. A random seed is used unless
      you pass one; the output prints it so any run can be replayed.

  node src/cli.ts reconcile --scenario <file> [--json]
  node src/cli.ts reconcile --source <file> --destination <file>
                            --as-of <time> --window <delay> [--json]
      Check your own exports. Times are ISO-8601 with a zone
      (2026-12-20T10:00:00Z); delays look like 15m, 90s, 2h.

  node src/cli.ts report [--out-dir <dir>] [--seed <n>]
      Write the one-page sample report (Markdown and HTML).

Exit codes: 0 pass · 1 check failed · 2 usage or input error`;

export interface Io {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
  readonly env: NodeJS.ProcessEnv;
  readonly isTty: boolean;
}

class UsageError extends Error {
  override readonly name = "UsageError";
}

function version(): string {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  return pkg.version;
}

function seedFrom(value: string | undefined): number {
  if (value === undefined) return randomInt(0, 2 ** 31);
  try {
    return parseSeed(value);
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}

function colorFlag(values: { color?: boolean | undefined; "no-color"?: boolean | undefined }): boolean | undefined {
  if (values["no-color"]) return false;
  if (values.color) return true;
  return undefined;
}

async function print(io: Io, lines: readonly string[], paceMs: number): Promise<void> {
  for (const line of lines) {
    io.out(line);
    if (paceMs > 0) await sleep(paceMs);
  }
}

async function demo(args: string[], io: Io): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      seed: { type: "string" },
      pace: { type: "string" },
      scenario: { type: "string" },
      color: { type: "boolean" },
      "no-color": { type: "boolean" },
    },
    strict: true,
  });
  const pace = values.pace === undefined ? 0 : Number(values.pace);
  if (!Number.isInteger(pace) || pace < 0 || pace > 5000) throw new UsageError("--pace must be a whole number of milliseconds from 0 to 5000");
  const scenario = await loadScenario(values.scenario ?? DEFAULT_SCENARIO);
  const outcome = runDemo(scenario, seedFrom(values.seed));
  const p = painter(shouldColor(colorFlag(values), io.env, io.isTty));
  await print(io, renderDemo(outcome, p, values.scenario), pace);
  return outcome.pass ? EXIT.pass : EXIT.fail;
}

async function scenarioFromFlags(values: Record<string, string | boolean | undefined>): Promise<Scenario> {
  if (typeof values["scenario"] === "string") return loadScenario(values["scenario"]);
  const missing = ["source", "destination", "as-of", "window"].filter((k) => typeof values[k] !== "string");
  if (missing.length > 0) {
    throw new UsageError(`reconcile needs --scenario, or all of --source, --destination, --as-of and --window (missing: ${missing.map((m) => `--${m}`).join(", ")})`);
  }
  const asOf = values["as-of"] as string;
  const window = values["window"] as string;
  return {
    name: "Your exports",
    source: parseSourceRecords(await readJsonFile(values["source"] as string), values["source"] as string),
    destination: parseDestinationRecords(await readJsonFile(values["destination"] as string), values["destination"] as string),
    asOf,
    asOfMs: parseTimestamp(asOf, "--as-of"),
    allowedDelay: window,
    allowedDelayMs: parseDuration(window, "--window"),
  };
}

async function reconcileCommand(args: string[], io: Io): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      scenario: { type: "string" },
      source: { type: "string" },
      destination: { type: "string" },
      "as-of": { type: "string" },
      window: { type: "string" },
      json: { type: "boolean" },
      color: { type: "boolean" },
      "no-color": { type: "boolean" },
    },
    strict: true,
  });
  const scenario = await scenarioFromFlags(values);
  const result = reconcile(scenario.source, scenario.destination, { asOfMs: scenario.asOfMs, allowedDelayMs: scenario.allowedDelayMs });
  const comparison = scenario.expected === undefined ? undefined : compareWithExpected(result, scenario.expected);
  const problems = result.counts.missing + result.counts.duplicate + result.counts.unexpected;
  const pass = comparison === undefined ? problems === 0 : comparison.pass;

  if (values.json) {
    io.out(JSON.stringify({ asOf: scenario.asOf, allowedDelay: scenario.allowedDelay, pass, counts: result.counts, classifications: result.classifications, ...(comparison ? { comparison } : {}) }, null, 2));
  } else {
    const p: Painter = painter(shouldColor(colorFlag(values), io.env, io.isTty));
    const run = { title: scenario.name, source: scenario.source, destination: scenario.destination, result, ...(comparison ? { comparison } : {}) };
    for (const line of renderRun(p, run)) io.out(line);
    io.out("");
    io.out(`  ${pass ? p.paint(" PASS ", "bold", "inverse", "green") : p.paint(" FAIL ", "bold", "inverse", "red")}  ${summarySentence(result)}`);
  }
  return pass ? EXIT.pass : EXIT.fail;
}

async function report(args: string[], io: Io): Promise<number> {
  const { values } = parseArgs({ args, options: { "out-dir": { type: "string" }, seed: { type: "string" } }, strict: true });
  // Imported lazily so the demo path stays as small as possible.
  const { writeReports, REPORT_SEED } = await import("./render/report.ts");
  const scenario = await loadScenario(DEFAULT_SCENARIO);
  const outcome = runDemo(scenario, values.seed === undefined ? REPORT_SEED : seedFrom(values.seed));
  const written = await writeReports(outcome, values["out-dir"] ?? "docs", version());
  for (const path of written) io.out(`wrote ${path}`);
  return outcome.pass ? EXIT.pass : EXIT.fail;
}

export async function main(argv: readonly string[], io: Io): Promise<number> {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case "demo":
        return await demo(rest, io);
      case "reconcile":
        return await reconcileCommand(rest, io);
      case "report":
        return await report(rest, io);
      case "--version":
      case "-v":
        io.out(version());
        return EXIT.pass;
      case undefined:
      case "help":
      case "--help":
      case "-h":
        io.out(HELP);
        return command === undefined ? EXIT.usage : EXIT.pass;
      default:
        throw new UsageError(`unknown command "${command}"`);
    }
  } catch (error) {
    if (error instanceof InputError || error instanceof ReconcileInputError) {
      io.err(`error: ${error.message}`);
      return EXIT.usage;
    }
    if (error instanceof UsageError || (error as { code?: string }).code?.startsWith("ERR_PARSE_ARGS")) {
      io.err(`error: ${(error as Error).message}\n\n${HELP}`);
      return EXIT.usage;
    }
    throw error;
  }
}

const invokedDirectly = process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const io: Io = {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
    env: process.env,
    isTty: Boolean(process.stdout.isTTY),
  };
  process.exitCode = await main(process.argv.slice(2), io);
}
