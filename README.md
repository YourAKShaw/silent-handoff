# silent-handoff

Find leads that silently fail between a web form and a CRM: missing, duplicated, or still in flight.

A lead fills in your form. Somewhere between the form, a webhook, an automation tool and the CRM, one of three things can go wrong without anyone noticing:

| Verdict | What happened | What it costs |
| :--- | :--- | :--- |
| **Missing** | The lead never reached the CRM | Nobody calls them back, and nobody knows they asked |
| **Duplicate** | A retry wrote the lead twice | Two people call the same prospect; lead counts and ad reports are inflated |
| **Pending** | Still inside the normal delay | Not a problem yet; check again after the window |

`silent-handoff` compares the two sides and gives every lead ID one verdict: clean, missing, duplicate, pending or unexpected (a CRM record with no form submission). It ships with a synthetic scenario and a one-page [sample report](docs/sample-report.md) ([HTML](docs/sample-report.html)).

## 60-second quickstart

You need Node.js 22.18 or newer. Nothing else: the tool has zero runtime dependencies.

```sh
node --version          # v22.18.0 or newer (nvm install 22 if not)
git clone https://github.com/YourAKShaw/silent-handoff.git
cd silent-handoff
npm run demo
```

The demo checks ten synthetic leads, then shuffles both inputs and checks again:

```text
  Lead  Expected    Observed    Result     Evidence
  04    duplicate   duplicate   ✔ match    In the CRM 2 times
  07    missing     missing     ✔ match    Not in the CRM after 50 min (window 15 min)
  09    pending     pending     ✔ match    Not in the CRM yet, 6 min in (window 15 min)
  ...
  ✔ PASS   Expected vs observed    run 1 10/10 · run 2 10/10
  ✔ PASS   Order independence      same verdict for every lead after shuffling
```

Every run picks a fresh shuffle and prints its seed. Replay any run exactly with `npm run demo -- --seed <n>`.

## Commands

| Command | What it does |
| :--- | :--- |
| `npm run demo` | Two runs on the synthetic scenario (as exported, then shuffled) with expected vs observed |
| `npm run demo -- --seed 163` | Same, with a fixed shuffle |
| `npm run demo:video` | Fixed seed, forced color and paced output, for screen recording |
| `npm run report` | Regenerate `docs/sample-report.md` and `docs/sample-report.html` |
| `npm run reconcile -- <flags>` | Check your own exports (see below) |
| `npm run check` | Typecheck and run the test suite (run `npm ci` once first) |

Exit codes: `0` pass, `1` check failed (silent failures found, or expectations not met), `2` usage or input error.

## Check your own exports

Export both sides for the same period as JSON, either a bare array or `{ "records": [...] }`:

```json
[{ "id": "L-1042", "submittedAt": "2026-12-20T09:54:00Z" }]
```

```json
[{ "id": "L-1042", "receivedAt": "2026-12-20T09:54:07Z" }]
```

Then run:

```sh
npm run reconcile -- \
  --source form-submissions.json \
  --destination crm-records.json \
  --as-of 2026-12-20T10:00:00Z \
  --window 15m
```

Add `--json` for machine-readable output. To pin expected verdicts, write a scenario file like [`fixtures/silent-handoff/scenario.json`](fixtures/silent-handoff/scenario.json) and pass `--scenario <file>`. A scenario's source and destination files must sit inside the scenario's own folder, so a scenario from someone else cannot point the tool at other files on your machine.

Input rules, all enforced with a message that names the file, record and field:

- IDs are 1 to 64 characters of letters, digits, `.`, `_`, `:` or `-`.
- Times are ISO-8601 **with a zone** (`Z` or `+05:30`). A time without a zone would depend on the machine's clock, so it is rejected.
- Each source ID appears once. A repeated form submission is an input error, not something to guess about.
- Unknown fields are dropped and never printed, so names, emails and phone numbers in an export do not leak into the output. Invalid JSON is reported by file name only, never with the offending text.
- Dates must exist: `2026-02-30` is rejected rather than rolled over to March.
- Files are capped at 10 MB and 100,000 records.

## How the check works

1. Count destination records for each ID.
2. A source ID with two or more destination records is **duplicate**; with exactly one, **clean**.
3. A source ID with none is **pending** while `asOf − submittedAt ≤ window` (the edge counts as inside), and **missing** after that.
4. A destination ID with no source record is **unexpected**.
5. Output is sorted by ID with a fixed, numeric-aware collation.

Because the check counts per ID and sorts its output, input order cannot change a verdict. The demo proves it on every run, and the test suite proves it across 500 seeded shuffles.

## Project layout

```text
src/reconcile.ts        the pure check: inputs in, one verdict per ID out
src/input.ts            validation of untrusted files and scenario loading
src/shuffle.ts          seeded Fisher-Yates shuffle (mulberry32)
src/explain.ts          plain-English verdicts and expected-vs-observed comparison
src/demo.ts             the two-run demonstration
src/render/terminal.ts  terminal output (color follows NO_COLOR and the terminal)
src/render/report.ts    the one-page Markdown and HTML report
src/cli.ts              commands and exit codes
fixtures/silent-handoff synthetic scenario: 10 form submissions, 9 CRM records
docs/                   sample report, demo recording script, decision records
```

## Limits

- Leads are matched on exact IDs. If an ID changes between systems, map it before checking.
- One run is one snapshot. Pending leads need a second check after the window closes.
- JSON input only for now. CSV exports need converting first.
- This repository contains synthetic data only. Never commit real lead, client or patient data.

Design decisions are recorded in [docs/adr](docs/adr). The recording plan for a short demo video is in [docs/demo-script.md](docs/demo-script.md).

## Development

```sh
npm ci            # installs TypeScript and Node types, used only for typechecking
npm run check     # typecheck + tests
npm run demo      # the same smoke run CI does
```

The code is TypeScript that Node runs directly through [type stripping](https://nodejs.org/api/typescript.html), so there is no build step. Read [CONTRIBUTING.md](CONTRIBUTING.md) for branches, commit messages and reviews.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md) first. Report security problems privately as described in [SECURITY.md](SECURITY.md), never in a public issue.

## License

Distributed under the MIT license. See [LICENSE](LICENSE) for details.
