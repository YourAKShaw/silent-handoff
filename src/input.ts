/**
 * Parse and validate untrusted input files before they reach the check.
 *
 * Every rule fails closed with a message that names the file, the record and
 * the field, so an operator can fix the export instead of guessing.
 */

import { open, realpath } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";

import { VERDICTS, type DestinationRecord, type SourceRecord, type Verdict } from "./reconcile.ts";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_RECORDS = 100_000;
export const MAX_DELAY_MS = 30 * 24 * 60 * 60 * 1000;

const ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;
// Printable text only: no control characters and no bidirectional overrides,
// so a scenario name cannot rewrite what the terminal shows.
const SAFE_TEXT = /^[^\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]{1,120}$/;
// Calendar date, time, optional fraction, and an explicit zone (Z or ±hh:mm).
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
const DURATION = /^(\d{1,9})(ms|s|m|h|d)$/;
const UNIT_MS = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

export class InputError extends Error {
  override readonly name = "InputError";
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(problems.length === 1 ? (problems[0] ?? "invalid input") : `${problems.length} input problems:\n- ${problems.join("\n- ")}`);
    this.problems = problems;
  }
}

/** Parse "15m", "90s", "2h", "500ms" or "1d" into milliseconds. `where` names the field in errors. */
export function parseDuration(text: string, where = "delay"): number {
  const match = DURATION.exec(text.trim());
  if (!match) throw new InputError([`${where}: "${text}" must look like 15m, 90s, 2h, 500ms or 1d`]);
  const ms = Number(match[1]) * UNIT_MS[match[2] as keyof typeof UNIT_MS];
  if (ms > MAX_DELAY_MS) throw new InputError([`${where}: "${text}" is longer than the 30-day limit`]);
  return ms;
}

/** True when the date and time parts name a real moment (no Feb 30, no 24:00). */
function realCalendarParts(text: string): boolean {
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(5, 7));
  const day = Number(text.slice(8, 10));
  const hour = Number(text.slice(11, 13));
  const minute = Number(text.slice(14, 16));
  const second = text[16] === ":" ? Number(text.slice(17, 19)) : 0;
  // Proleptic Gregorian leap rule, computed directly: Date.UTC maps years 0-99 to 1900-1999.
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth && hour <= 23 && minute <= 59 && second <= 59;
}

/** Parse an ISO-8601 timestamp that states its time zone. */
export function parseTimestamp(text: string, where: string): number {
  const ms = ISO_WITH_ZONE.test(text) && realCalendarParts(text) ? Date.parse(text) : Number.NaN;
  if (Number.isNaN(ms)) {
    throw new InputError([`${where}: "${text}" must be an ISO-8601 time with a zone, like 2026-12-20T10:00:00Z`]);
  }
  return ms;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Accept either a bare array of records or `{ "records": [...] }`. */
function recordsOf(document: unknown, label: string): unknown[] {
  const records = Array.isArray(document) ? document : isObject(document) ? document["records"] : undefined;
  if (!Array.isArray(records)) throw new InputError([`${label}: expected an array of records or { "records": [...] }`]);
  if (records.length > MAX_RECORDS) throw new InputError([`${label}: ${records.length} records exceeds the ${MAX_RECORDS} limit`]);
  return records;
}

function checkId(value: unknown, where: string, problems: string[]): value is string {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) {
    problems.push(`${where}.id: must be 1-64 characters of letters, digits, ".", "_", ":" or "-"`);
    return false;
  }
  return true;
}

function checkTime(value: unknown, where: string, problems: string[]): value is string {
  try {
    if (typeof value !== "string") throw new InputError([`${where}: must be a string`]);
    parseTimestamp(value, where);
    return true;
  } catch (error) {
    problems.push(error instanceof InputError ? (error.problems[0] ?? where) : where);
    return false;
  }
}

export function parseSourceRecords(document: unknown, label = "source"): SourceRecord[] {
  const problems: string[] = [];
  const out: SourceRecord[] = [];
  recordsOf(document, label).forEach((raw, i) => {
    const where = `${label}: records[${i}]`;
    if (!isObject(raw)) {
      problems.push(`${where}: must be an object`);
      return;
    }
    const idOk = checkId(raw["id"], where, problems);
    const timeOk = checkTime(raw["submittedAt"], `${where}.submittedAt`, problems);
    if (idOk && timeOk) out.push({ id: raw["id"] as string, submittedAt: raw["submittedAt"] as string });
  });
  if (problems.length > 0) throw new InputError(problems);
  return out;
}

export function parseDestinationRecords(document: unknown, label = "destination"): DestinationRecord[] {
  const problems: string[] = [];
  const out: DestinationRecord[] = [];
  recordsOf(document, label).forEach((raw, i) => {
    const where = `${label}: records[${i}]`;
    if (!isObject(raw)) {
      problems.push(`${where}: must be an object`);
      return;
    }
    const idOk = checkId(raw["id"], where, problems);
    const receivedAt = raw["receivedAt"];
    const timeOk = receivedAt === undefined || checkTime(receivedAt, `${where}.receivedAt`, problems);
    if (idOk && timeOk) {
      out.push(receivedAt === undefined ? { id: raw["id"] as string } : { id: raw["id"] as string, receivedAt: receivedAt as string });
    }
  });
  if (problems.length > 0) throw new InputError(problems);
  return out;
}

/**
 * Read a file through one open handle: it must be a regular file, and no
 * more than its checked size (itself capped at MAX_FILE_BYTES) is read,
 * whatever happens to the file meanwhile.
 */
async function readBounded(path: string): Promise<string> {
  let handle;
  try {
    handle = await open(path, "r");
  } catch {
    throw new InputError([`${path}: file not found or not readable`]);
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new InputError([`${path}: not a regular file`]);
    if (info.size > MAX_FILE_BYTES) throw new InputError([`${path}: ${info.size} bytes exceeds the ${MAX_FILE_BYTES}-byte limit`]);
    // One byte of headroom detects a file that grew after the size check.
    const buffer = Buffer.alloc(info.size + 1);
    let length = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
      if (length > info.size) throw new InputError([`${path}: changed while being read; try again`]);
    }
    return buffer.toString("utf8", 0, length);
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError([`${path}: could not be read`]);
  } finally {
    await handle.close();
  }
}

/** Read and parse a JSON file. Parse errors never echo file contents. */
export async function readJsonFile(path: string): Promise<unknown> {
  const text = await readBounded(path);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new InputError([`${path}: not valid JSON`]);
  }
}

/** A scenario bundles both inputs, the check settings and, optionally, the expected verdicts. */
export interface Scenario {
  readonly name: string;
  readonly source: readonly SourceRecord[];
  readonly destination: readonly DestinationRecord[];
  readonly asOfMs: number;
  readonly asOf: string;
  readonly allowedDelayMs: number;
  readonly allowedDelay: string;
  /** Expected verdict per ID, when the scenario states one. */
  readonly expected?: ReadonlyMap<string, Verdict>;
}

function parseExpected(raw: unknown, label: string): Map<string, Verdict> {
  if (!isObject(raw)) throw new InputError([`${label}: expected: must map each verdict to a list of IDs`]);
  const expected = new Map<string, Verdict>();
  const problems: string[] = [];
  for (const [key, ids] of Object.entries(raw)) {
    if (!(VERDICTS as readonly string[]).includes(key)) {
      problems.push(`${label}: expected.${key}: unknown verdict (use ${VERDICTS.join(", ")})`);
      continue;
    }
    if (!Array.isArray(ids)) {
      problems.push(`${label}: expected.${key}: must be a list of IDs`);
      continue;
    }
    for (const id of ids) {
      if (typeof id !== "string" || !ID_PATTERN.test(id)) problems.push(`${label}: expected.${key}: IDs must be 1-64 characters of letters, digits, ".", "_", ":" or "-"`);
      else if (expected.has(id)) problems.push(`${label}: expected: ID ${id} is listed under two verdicts`);
      else expected.set(id, key as Verdict);
    }
  }
  if (problems.length > 0) throw new InputError(problems);
  return expected;
}

/**
 * Resolve a path named inside a scenario and require it to stay within the
 * scenario's folder, after following symlinks. A scenario from someone else
 * can then only point at files that ship beside it.
 */
async function insideFolder(base: string, target: string, where: string): Promise<string> {
  const outside = (root: string, p: string) => {
    const rel = relative(root, p);
    return rel === "" || rel.startsWith("..") || isAbsolute(rel);
  };
  const resolved = resolve(base, target);
  if (isAbsolute(target) || outside(base, resolved)) {
    throw new InputError([`${where}: must be a file inside the scenario's folder`]);
  }
  try {
    const [realBase, realTarget] = await Promise.all([realpath(base), realpath(resolved)]);
    if (outside(realBase, realTarget)) throw new InputError([`${where}: must be a file inside the scenario's folder`]);
  } catch (error) {
    if (error instanceof InputError) throw error;
    // A missing file is reported by the read that follows, with its path.
  }
  return resolved;
}

/**
 * Load a scenario file. Its "source" and "destination" paths are resolved
 * relative to the scenario file and must stay inside its folder.
 */
export async function loadScenario(scenarioPath: string): Promise<Scenario> {
  const raw = await readJsonFile(scenarioPath);
  const label = scenarioPath;
  if (!isObject(raw)) throw new InputError([`${scenarioPath}: must be a JSON object`]);
  const { name, source, destination, asOf, allowedDelay, expected } = raw;
  const problems: string[] = [];
  if (typeof source !== "string") problems.push(`${label}: source: path to the source file is required`);
  if (typeof destination !== "string") problems.push(`${label}: destination: path to the destination file is required`);
  if (typeof asOf !== "string") problems.push(`${label}: asOf: ISO-8601 time is required`);
  if (typeof allowedDelay !== "string") problems.push(`${label}: allowedDelay: a delay like "15m" is required`);
  if (name !== undefined && (typeof name !== "string" || !SAFE_TEXT.test(name))) {
    problems.push(`${label}: name: must be 1-120 printable characters, with no control characters`);
  }
  if (problems.length > 0) throw new InputError(problems);

  const base = dirname(resolve(scenarioPath));
  const sourcePath = await insideFolder(base, source as string, `${label}: source`);
  const destinationPath = await insideFolder(base, destination as string, `${label}: destination`);
  const scenario: Scenario = {
    name: typeof name === "string" ? name : scenarioPath,
    source: parseSourceRecords(await readJsonFile(sourcePath), sourcePath),
    destination: parseDestinationRecords(await readJsonFile(destinationPath), destinationPath),
    asOfMs: parseTimestamp(asOf as string, `${label}: asOf`),
    asOf: asOf as string,
    allowedDelayMs: parseDuration(allowedDelay as string, `${label}: allowedDelay`),
    allowedDelay: allowedDelay as string,
    ...(expected === undefined ? {} : { expected: parseExpected(expected, label) }),
  };
  return scenario;
}
