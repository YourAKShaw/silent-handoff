# Demo recording script

A plan for a 60 to 90 second screen recording of the silent-handoff demo. All data is synthetic.

## Before you record

1. Use a terminal about 100 columns wide and 40 rows tall, with a large font (18 pt or more) so phone viewers can read it.
2. Use a dark theme with standard ANSI colors. Red, yellow, cyan and green carry meaning, and every one is also spelled out in words.
3. `cd` into the repository and run `clear`.
4. Do one dry run off camera: `npm run demo:video`.
5. Open `docs/sample-report.html` in a browser tab, ready for the closing shot.

`npm run demo:video` uses seed 163, forces color and prints one line every 120 ms, so the output scrolls at a readable pace. Change the pace with `npm run demo -- --seed 163 --color --pace 200`.

## Shot list

| Time | On screen | Voiceover |
| :--- | :--- | :--- |
| 0:00 to 0:08 | Clean terminal | "A lead fills in your form. Does it actually reach your CRM? Exactly once?" |
| 0:08 to 0:15 | Type `npm run demo:video` | "Ten synthetic leads go in. Here's what the CRM got." |
| 0:15 to 0:30 | Run 1: the two ID strips, then the table | "Lead 07 never arrived. Lead 04 arrived twice, because a retry wrote it again. Lead 09 is still inside the fifteen-minute window, so it's pending, not lost. The other seven are clean." |
| 0:30 to 0:45 | Run 2: shuffled strips and table | "Now shuffle both lists and check again. Same verdict for every lead. The order an export comes in can't change the answer." |
| 0:45 to 1:00 | Verdict block and business meanings | "Missing means nobody calls that person back. Duplicate means two people call the same prospect and your numbers are inflated." |
| 1:00 to 1:15 | Browser: `docs/sample-report.html` | "And this is the one-page report a business owner actually reads." |

Keep the claims to what the screen shows. The demo uses synthetic data, so do not present it as a client result.

## Commands used

```sh
npm run demo:video
```

Open the report with `xdg-open docs/sample-report.html` on Linux or `open docs/sample-report.html` on macOS.
