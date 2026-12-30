# Eventfold

[**Inspect the sample log**](https://belkheertamam.github.io/eventfold/) · [Analysis code](eventfold.js) · [Tests](test/eventfold.test.js)

A webhook failed twice, then returned 200. Did another attempt arrive after that? Eventfold groups JSON Lines by event ID and shows each response in chronological order. It runs in the browser without a backend or dependencies.

## Try it in a minute

1. Open the demo or download this repository and open `index.html` in a modern browser.
2. Select **No 2xx** to find `sync_508`. A timeout and a 502 are the only observations for this ID.
3. Switch to **Multiple 2xx** and expand `invoice_342`. A 200 and a 204 arrived five seconds apart. The log shows two acknowledgements. Check your application records before concluding that the invoice was processed twice.

## Read a local log

Choose **Open JSONL** and paste the following lines. Select **Analyze** to see one recovered event. The two timestamps are three seconds apart after converting to UTC.

```jsonl
{"id":"evt_01","at":"2026-05-12T12:00:03+03:00","status":204}
{"id":"evt_01","at":"2026-05-12T09:00:00Z","status":503}
```

Each nonblank line represents one observed attempt. Bring only these three fields. Remove tokens, payloads and personal data before opening a log.

| Field | Format |
| --- | --- |
| `id` | Nonblank string, matched exactly and case-sensitively. Use one endpoint at a time if IDs repeat across destinations. |
| `at` | ISO date and time with seconds and a required zone (`Z` or ±HH:MM). Optional fractional seconds have 1–3 digits. |
| `status` | Integer HTTP code from 100 to 599, or 0 for a timeout. Only 200–299 count as acknowledgements. |

Input is limited to **2 MiB of UTF-8 text and 10,000 attempts**. The parser reports up to 20 errors with line numbers. Invalid input leaves the previous analysis intact. The app performs no network requests with your log and saves no history. For offline use, open the local copy.

## Interpret the results

- **No 2xx** means that no acknowledgement appears in the supplied log.
- **Recovered** means at least one unsuccessful attempt preceded the first 2xx.
- **Multiple 2xx** includes every ID with two or more acknowledgements.
- **After 2xx** includes IDs with any subsequent attempt, even one that failed.

The filters count event IDs and can overlap. The heading counts individual attempts. Equal timestamps follow input order. Identical rows remain separate because the tool cannot distinguish a repeated delivery from a duplicate log line. Elapsed time spans the first and last observations for one ID.

## Run the tests

With a current Node.js LTS, run this from the repository root. No install step is needed.

```sh
node --test
```

The tests cover time zone conversion, out-of-order arrivals, tied timestamps, invalid dates, repeat responses and input limits. The same parser is available in Node through `require("./eventfold.js").analyze(text)`.
