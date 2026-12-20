/**
 * The two-run demonstration: check the scenario as given, then shuffle both
 * inputs with a seed and check again. Both runs must match the expected
 * verdicts and each other.
 */

import { compareWithExpected, type Comparison } from "./explain.ts";
import type { Scenario } from "./input.ts";
import { reconcile, sameClassifications, type DestinationRecord, type ReconcileResult, type SourceRecord } from "./reconcile.ts";
import { mulberry32, shuffled } from "./shuffle.ts";

export interface DemoRun {
  readonly title: string;
  readonly source: readonly SourceRecord[];
  readonly destination: readonly DestinationRecord[];
  readonly result: ReconcileResult;
  /** Present when the scenario states expected verdicts. */
  readonly comparison?: Comparison;
}

export interface DemoOutcome {
  readonly scenario: Scenario;
  readonly seed: number;
  readonly runs: readonly [DemoRun, DemoRun];
  readonly orderIndependent: boolean;
  /** Every run matches its expectations (when stated) and the runs agree. */
  readonly pass: boolean;
}

function run(title: string, scenario: Scenario, source: readonly SourceRecord[], destination: readonly DestinationRecord[]): DemoRun {
  const result = reconcile(source, destination, { asOfMs: scenario.asOfMs, allowedDelayMs: scenario.allowedDelayMs });
  return {
    title,
    source,
    destination,
    result,
    ...(scenario.expected === undefined ? {} : { comparison: compareWithExpected(result, scenario.expected) }),
  };
}

export function runDemo(scenario: Scenario, seed: number): DemoOutcome {
  const first = run("Run 1 · inputs as exported", scenario, scenario.source, scenario.destination);
  const random = mulberry32(seed);
  const second = run(
    `Run 2 · both inputs shuffled (seed ${seed})`,
    scenario,
    shuffled(scenario.source, random),
    shuffled(scenario.destination, random),
  );
  const orderIndependent = sameClassifications(first.result, second.result);
  const expectationsMet = [first, second].every((r) => r.comparison === undefined || r.comparison.pass);
  return { scenario, seed, runs: [first, second], orderIndependent, pass: orderIndependent && expectationsMet };
}
