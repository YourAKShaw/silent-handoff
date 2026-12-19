# Lead handoff check: sample report

> **Synthetic demonstration data.** No real lead, client or patient data is used.

| | |
| :--- | :--- |
| Question | Did every lead from the web form reach the CRM exactly once? |
| Scenario | First training dungeon: the silent handoff |
| Data as of | 20 Dec 2026, 10:00 UTC |
| Allowed delay | 15 min |
| Inputs | 10 form submissions, 9 CRM records |
| Tool | silent-handoff 0.1.0 |

## Result: PASS. The check found every planted failure, and shuffling changed nothing.

2 of 10 leads failed silently (1 missing, 1 duplicated). 1 still in flight.

| Verdict | Leads | Count |
| :--- | :--- | ---: |
| Missing | 07 | 1 |
| Duplicate | 04 | 1 |
| Unexpected | none | 0 |
| Pending | 09 | 1 |
| Clean | 01, 02, 03, 05, 06, 08, 10 | 7 |

## Expected vs observed

| Lead | Expected | Observed | Match | Evidence |
| :--- | :--- | :--- | :--- | :--- |
| 01 | clean | clean | yes | In the CRM once |
| 02 | clean | clean | yes | In the CRM once |
| 03 | clean | clean | yes | In the CRM once |
| 04 | duplicate | duplicate | yes | In the CRM 2 times |
| 05 | clean | clean | yes | In the CRM once |
| 06 | clean | clean | yes | In the CRM once |
| 07 | missing | missing | yes | Not in the CRM after 50 min (window 15 min) |
| 08 | clean | clean | yes | In the CRM once |
| 09 | pending | pending | yes | Not in the CRM yet, 6 min in (window 15 min) |
| 10 | clean | clean | yes | In the CRM once |

- Run 1, inputs as exported: 10 of 10 leads match.
- Run 2, both inputs shuffled with seed 163: 10 of 10 leads match.
- Order independence: every lead got the same verdict in both runs.

## What each verdict means for your business

- **Missing (07).** Someone filled in your form, but their details never reached your CRM. Nobody will call them back, and nobody will know they asked.
- **Duplicate (04).** The same lead was written twice, usually by a retry. Two people may call the same prospect, and lead counts and ad reports are inflated.
- **Pending (09).** Still inside the normal delay. Not a problem yet: check again after the window closes. If it still has not arrived, it is missing.
- **Clean (01, 02, 03, 05, 06, 08, 10).** Arrived once, as it should. Nothing to do.

## How the check works

1. Take a read-only export of form submissions and of CRM records for the same period.
2. Count CRM records for each lead ID. Two or more is a duplicate, one is clean. None is pending while the lead is inside the allowed delay, and missing after it. A CRM record with no submission is unexpected.
3. Shuffle both exports and check again. A correct check gives every lead the same verdict.

## Limits

- Leads are matched on exact IDs. If the ID changes between systems, map it first.
- This is one snapshot. Pending leads need a second look after the window closes.
- This sample uses made-up data. A real review uses your own exports, with read-only access you approve.
