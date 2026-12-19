# csv-dialect

[![npm version](https://img.shields.io/npm/v/csv-dialect)](https://www.npmjs.com/package/csv-dialect)
[![CI status](https://github.com/afrizaldm/csv-dialect/actions/workflows/ci.yml/badge.svg)](https://github.com/afrizaldm/csv-dialect/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/afrizaldm/csv-dialect/blob/main/LICENSE)

`csv-dialect` 0.1.1 inspects an already-decoded CSV text sample and reports the likely dialect: delimiter, quote character, escape style, BOM, line ending, a tri-state header hint, a bounded confidence score, cues, and diagnostics. Two adapters, `toCsvParseOptions` and `toPapaparseConfig`, turn that result into plain option objects for `csv-parse` and Papa Parse.

- Version `0.1.1`, MIT licensed, ESM, Node.js `>=20` and Bun `>=1.4.5`, zero runtime dependencies, TypeScript declarations included.
- [Install from npm](#installation) or run the [quickstart from this repository](#quickstart-from-this-repository).
- A caller chooses the sample. There is no options parameter in 0.1.1, and the library does no network, filesystem, or logging work.
- See [CHANGELOG.md](https://github.com/afrizaldm/csv-dialect/blob/main/CHANGELOG.md) for release notes.

## Why choose csv-dialect?

`csv-dialect` is a focused detector you run before parsing, not a replacement for a CSV parser. It helps people, tools, and agents that receive CSV they did not produce get an explicit, explainable answer about the sample's syntax before they commit to parser options.

- **Whole syntax profile in one call.** `detectDialect(sample)` returns the delimiter, quote character, escape style, BOM, line ending, and tri-state header hint together, instead of leaving you to configure each option by hand or glue together separate guesses.
- **Uncertainty is part of the result.** Alongside the detected dialect you get a bounded confidence score (`0..0.99`), a confidence band, an `ambiguous` flag, ranked delimiter candidates, cues, and diagnostics. High confidence is evidence-gated, and headerless decimal-comma grids such as `"1,23;4,56\n7,89;1,01"` stay explicitly ambiguous rather than being guessed silently.
- **Explainable and deterministic.** The same input always returns the same result. Damaged or unusual content (unclosed quote, invalid closing quote, mixed quote characters, ragged rows, mixed line endings, ignored blank rows) is reported through stable cue codes and severities, with plain-English messages for logs and reviews.
- **Works with the parser you already use.** `toCsvParseOptions(result)` and `toPapaparseConfig(result)` map a detection to fresh, syntax-only option objects for `csv-parse` or Papa Parse. The adapters never import a parser at runtime and never add hidden relax, repair, trim, or dynamic-typing options.
- **Small surface, no side effects.** Zero runtime dependencies, pure synchronous detection with no network, filesystem, or logging calls, ESM plus self-contained TypeScript declarations, and Node.js `>=20` / Bun `>=1.4.5` support.
- **Contract-tested.** 20 committed fixtures, 96 tests in Node and Bun, 22 success vectors plus 8 error/boundary vectors, invariant checks, and real-parser compatibility tests against pinned `csv-parse@7.0.3` and `papaparse@5.7.2`.

| Need | `csv-dialect` | A CSV parser alone (for example `csv-parse` or Papa Parse) | Hand-written sniffing |
|---|---|---|---|
| Parse rows and stream records | Not its job; pair it with a parser through the adapters | Yes, that is the parser's core job | No |
| Decide delimiter, quote, escape, BOM, and line ending together | Yes, one `DetectionResult` for all of them | Parser-specific options or partial auto-detection; coverage varies by parser and version | You design, test, and maintain the heuristics |
| Show confidence, ambiguity, ranked candidates, and cues | Yes, with explicit low/medium/high bands and evidence-gated high confidence | Not a standard parser output; varies by parser and version | Only if you build and maintain it |
| Header hint without schema inference | Tri-state `present` / `absent` / `uncertain` hint | Usually an explicit caller option; automatic guessing varies | Up to your implementation |
| Zero runtime dependencies and no I/O | Yes | Depends on the parser | Depends on your code |
| Repair malformed CSV, infer types, or convert locales | No, out of scope; cues tell you what looks wrong | Parser-dependent; may need extra options or plugins | Up to your implementation |

**Pick `csv-dialect` when** you need to inspect an unknown CSV sample first and then hand explicit options to a parser; when you want explainable output for logs, tests, or automated pipelines; or when you are building an agent or ingestion tool that must surface ambiguity instead of guessing.

**Choose another tool when** you need the parser itself (use `csv-parse` or Papa Parse, optionally with `csv-dialect` in front), byte encoding detection (the input here is already decoded text), streaming row parsing, delimiter or quote styles outside the documented set, or automatic CSV repair and type conversion.

## Installation

Install the package with npm:

```sh
npm install csv-dialect
```

With Bun:

```sh
bun add csv-dialect
```

Then import it from the package name:

```js
import { detectDialect, toCsvParseOptions, toPapaparseConfig } from 'csv-dialect';
```

To work on the package from source, see [Quickstart from this repository](#quickstart-from-this-repository).

## Runtime and TypeScript support

`csv-dialect` ships ESM JavaScript plus self-contained TypeScript declarations. Public declarations do not depend on Node or Bun ambient types, so consumers need no extra type package.

**Compatibility:** Node.js `>=20` and Bun `>=1.4.5` are the declared baselines. This repository was tested on Node `v26.15.1` with npm `11.21.3` (`npm run typecheck`, `npm test`, `npm run demo`) and on Bun `1.5.0` (`npm run test:bun`, `npm run demo:bun`). The TypeScript declarations are checked with the pinned TypeScript `5.9.3` dev dependency through `npm run test:types` under both `NodeNext` and `Bundler` module resolution. Other Node 20+ or Bun versions were not exercised here, so no support claim is made for them.

Both runtimes execute the same six test files and 96 tests, including the pinned real-parser tests: Node reports 96 passed and 0 failed via `npm test`, and Bun reports 96 passed and 0 failed via `npm run test:bun`, whose output also includes the exact line `committed fixture suite: 20/20 matched expected dialect/flags`.

After `npm ci`, run the Node, Bun, and type-check paths:

```sh
npm run typecheck
npm run build
npm test
npm run demo
npm run test:bun      # or: bun run test:bun
npm run demo:bun      # or: bun run demo:bun
npm run test:types    # or: bun run test:types
```

Each Bun and type-check script builds `dist` first. `test:bun` runs the full suite with Bun's test runner; `demo:bun` runs the same quickstart demo as Node; `test:types` typechecks a TypeScript consumer importing only the package name `csv-dialect` under both `NodeNext` and `Bundler` module resolution with strict settings, `skipLibCheck: false`, and no Node or Bun ambient types, then runs that consumer with Bun.

### TypeScript usage

```ts
import {
  CsvDialectError,
  detectDialect,
  toCsvParseOptions,
  toPapaparseConfig,
  type CsvParseOptions,
  type DetectionResult,
  type PapaparseConfig,
} from 'csv-dialect';

let result: DetectionResult;
try {
  result = detectDialect('product;price;stock\nbread;1,50;12\nmilk;2,75;8');
} catch (error: unknown) {
  if (error instanceof CsvDialectError) {
    // error.code: 'ERR_INVALID_INPUT' | 'ERR_EMPTY_INPUT' | 'ERR_TOO_SHORT'
    console.error(error.code, error.message);
  }
  throw error;
}

const csvParseOptions: CsvParseOptions = toCsvParseOptions(result);
const papaparseConfig: PapaparseConfig = toPapaparseConfig(result);
console.log(csvParseOptions, papaparseConfig);
```

The TypeScript consumer in `test/types/consumer.ts` follows this pattern without `any` or suppression comments and prints a deterministic JSON check (delimiter `;`, confidence `0.99`, both adapter objects, and `emptyInputErrorCode: "ERR_EMPTY_INPUT"`) when run with Bun.

**Support limits:** imports are ESM-only; there is no CJS build or `require` condition. Bun support is verified on Bun `1.5.0` only. No browser, Deno, or edge-runtime support is claimed. Bun and TypeScript support adds no public API, detector behavior, parser-compatibility claim, or accuracy percentage. See [ADR 0002](https://github.com/afrizaldm/csv-dialect/blob/main/docs/adr/0002-runtime-and-typescript-support.md) for the full decision.

## Quickstart from this repository

```sh
npm ci
npm run build
npm run test
npm run demo
```

`dist/` is generated by `npm run build` and is not committed. `demo/quickstart.mjs` imports the built entry point `./dist/index.js`. When the package is installed from npm, import it from the package name:

```js
import {
  detectDialect,
  toCsvParseOptions,
  toPapaparseConfig,
  CsvDialectError,
} from 'csv-dialect';

const sample = 'product;price;stock\nbread;1,50;12\nmilk;2,75;8\ncoffee;3,25;5';

let detection;
try {
  detection = detectDialect(sample);
} catch (error) {
  if (error instanceof CsvDialectError) {
    // error.code is one of: ERR_INVALID_INPUT, ERR_EMPTY_INPUT, ERR_TOO_SHORT
    console.error(error.code, error.message);
  }
  throw error;
}

// Inspect before parsing. A low score means the delimiter reading is unreliable.
if (detection.ambiguous) {
  console.warn('Do not trust this dialect silently:', detection.confidence, detection.cues);
}
// The header hint is separate from dialect confidence.
if (detection.dialect.header === 'uncertain') {
  console.warn('Header presence is unclear; both adapters map it to false.');
}

const csvParseOptions = toCsvParseOptions(detection);
const papaConfig = toPapaparseConfig(detection);
// Pass these objects to csv-parse and Papa Parse respectively.
console.log(csvParseOptions, papaConfig);
```

### Three honest outcomes

| Outcome | How to recognize it | What to do |
|---|---|---|
| Use | `ambiguous: false` and `band: 'high'`, backed by at least two consistent records and a clear margin | The syntax mapping is reliable. Still read cues such as `inconsistent_field_counts` or `header_uncertain` before assuming clean rows or headers. |
| Inspect | `ambiguous: true`, `band: 'low'`, `confidence <= 0.50`, plus cues and candidates | Check `cues`, `candidates`, diagnostics, or a small real parse before trusting parser output. |
| Stop | `detectDialect` throws `CsvDialectError` | Fix the input. There is no sample to inspect. |

**Medium band is neither Use nor Inspect.** When `band: 'medium'` (`confidence > 0.50` and `< 0.80`) with `ambiguous: false`, the result is not a high-confidence Use and is not Inspect. Treat it as provisional: check `cues` and `candidates`, or verify with a small real parse before trusting parser output.

## Demo output

`npm run demo` runs offline, exits 0, and prints detection plus both adapter objects for a normal sample and a tricky ambiguous sample. Actual output:

```text
=== Normal: semicolon CSV with comma decimals and a header ===
dialect: {"delimiter":";","quote":"\"","escape":"double","bom":false,"lineEnding":"lf","header":"present"}
confidence: 0.99 (high), ambiguous: false
cues: decimal_comma_suspected (info), quote_not_observed (info), escape_not_observed (info)
candidates: ";" score=1 modal=3 records=4/4; "," score=0.75 modal=2 records=3/4
csv-parse options: {"bom":false,"delimiter":";","quote":"\"","escape":"\"","record_delimiter":"\n","columns":true}
papaparse config: {"delimiter":";","newline":"\n","quoteChar":"\"","escapeChar":"\"","header":true}

=== Tricky: headerless decimal-comma grid (ambiguous) ===
dialect: {"delimiter":";","quote":"\"","escape":"double","bom":false,"lineEnding":"lf","header":"absent"}
confidence: 0 (low), ambiguous: true
cues: ambiguous_delimiter (warning), decimal_comma_suspected (info), quote_not_observed (info), escape_not_observed (info)
candidates: ";" score=1 modal=2 records=2/2; "," score=1 modal=3 records=2/2
csv-parse options: {"bom":false,"delimiter":";","quote":"\"","escape":"\"","record_delimiter":"\n","columns":false}
papaparse config: {"delimiter":";","newline":"\n","quoteChar":"\"","escapeChar":"\"","header":false}
```

The second case is honest about a real ambiguity: `1,23;4,56\n7,89;1,01` can be read as semicolon-separated localized decimal numbers or as comma-separated fields containing semicolons. The display tie preference shows semicolon first, keeps comma as the runner-up candidate, reports confidence `0`, and sets `ambiguous: true`. Comma is never chosen in the high band for that headerless grid.

## Adapter mapping

Both adapters read only `detection.dialect`, return a fresh plain object, never mutate the detection result, never re-run detection, and never import the parser package at runtime. They emit exactly these keys and add no relax, repair, skip, trim, cast, or dynamic-typing options.

| Detection fact | `toCsvParseOptions` (csv-parse) | `toPapaparseConfig` (Papa Parse) |
|---|---|---|
| `delimiter` | `delimiter` | `delimiter` |
| `quote` | `quote` | `quoteChar` |
| `escape` | `escape`: active `quote` for `double` (`"` or `'`), one `\` for `backslash` | `escapeChar`: active `quote` for `double` (`"` or `'`), one `\` for `backslash` |
| `bom` | `bom`: boolean | No key. Papa Parse strips a leading BOM itself; the adapter never adds `bom`. |
| `lineEnding` | `record_delimiter`: `\r\n`, `\n`, or `\r` for `crlf`, `lf`, `cr`; key absent for `mixed` and `none` | `newline`: the same values; key absent for `mixed` and `none` |
| `header` | `columns`: `true` only for `present`, otherwise `false` | `header`: `true` only for `present`, otherwise `false` |

For doubled-quote style, the adapters emit the active quote character as `escape` / `escapeChar`: `"` when `dialect.quote` is `"`, and `'` when it is `'`. Backslash style emits one backslash character. Optional keys are omitted entirely (not set to `undefined`) when `lineEnding` is `mixed` or `none`, so the parser can auto-detect. Header fallback is deliberate: `dialect.header === 'uncertain'` maps to `columns: false` and `header: false`. Callers who need certainty must inspect `dialect.header` themselves.

A malformed adapter argument (not an object, missing/non-object `dialect`, or a dialect field outside its allowed domain) throws a native `TypeError` with a non-empty message. It is not a `CsvDialectError`. Every valid `DetectionResult`, including low-confidence, ambiguous, and uncertain-header results, maps to options without throwing.

## Limits and honest behavior

- **Confidence is a heuristic score, not a probability.** It is in `0..0.99`, rounded to 3 decimals, and never `1.0`. Bands are `low` (`<= 0.50`), `medium` (`> 0.50` and `< 0.80`), and `high` (`>= 0.80`), computed from the rounded score. `ambiguous === (confidence <= 0.50) === (band === 'low')`.
- **High confidence is evidence-gated.** It requires at least two structurally consistent records and a clear margin over the runner-up; quote damage caps the score at `0.35` and mixed quote characters cap it at `0.50`. A one-row sample never earns high confidence.
- **Detector, not parser.** This library does not validate, repair, or rewrite CSV, and it does not infer field types or convert numbers. Parsing stays with your parser.
- **Text in, not bytes.** Input is a decoded JavaScript string. Character encoding detection is out of scope. A UTF-8 BOM appears in a decoded string as U+FEFF at index 0; the detector strips one leading mark for analysis and reports `dialect.bom: true`.
- **Limited syntax surface.** Supported delimiters are comma, semicolon, tab, and pipe. Quote characters are `"` and `'`. Escape styles are doubled quotes (the active quote character) and backslash escaping. Unobserved quote or escape defaults to `"` / `double` and is reported through `quote_not_observed` / `escape_not_observed`.
- **Header is a tri-state hint.** `dialect.header` is `present`, `absent`, or `uncertain` and never changes confidence or `ambiguous`. The heuristic only looks for type contrast and first-row sanity, with no keyword list, locale knowledge, or semantic model. All-text tables, duplicate or empty first-row labels, single-column text, and conflicting columns stay `uncertain`; numeric year headers over numeric data can read as `absent`. One aligned data row can decide.
- **Headerless decimal-comma grids are ambiguous by design.** Semicolon is displayed first, comma stays in `candidates`, confidence is `0`, and cues explain the tie. Locale decimal conversion is the caller's job.
- **Blank lines and final terminators.** Empty lines are ignored while scoring field widths and counted in `blankRecordsIgnored`, a line containing spaces counts as a one-field record, and a final trailing terminator does not create a phantom record. Adapters add no blank-line skip flags; parser defaults for blank lines are the caller's concern.
- **Unusable input throws; damaged content does not.** Non-string input, empty/whitespace-only/BOM-only/BOM-plus-whitespace input, and samples with fewer than two non-whitespace characters after removing one leading BOM throw `CsvDialectError` with a stable code. Unclosed quotes, invalid closing text, ragged rows, delimiter ties, single columns, and unclear headers return a result with cues.

## Cue reference

`cues` is an array of `{ code, severity, message }` in the canonical order below. Codes and severities are stable; messages are plain English explanations and not a stable contract. A code that is not listed for a result did not fire.

| # | Code | Severity | Fires when |
|---|---|---|---|
| 1 | `bom_detected` | `info` | `dialect.bom === true` |
| 2 | `no_delimiter_evidence` | `warning` | `candidates.length === 0` (single column, plain text, or quoted single-column fields) |
| 3 | `ambiguous_delimiter` | `warning` | At least two candidates exist and the effective top gap is below `0.25`. This always implies `confidence <= 0.50`, `band: 'low'`, and `ambiguous: true`. |
| 4 | `decimal_comma_suspected` | `info` | The displayed delimiter is not comma and a field looks like a comma-decimal number (`^[+-]?\d+,\d+$`) |
| 5 | `single_record` | `warning` | `diagnostics.records === 1` |
| 6 | `inconsistent_field_counts` | `warning` | `diagnostics.irregularRecords > 0` |
| 7 | `blank_rows_ignored` | `info` | `diagnostics.blankRecordsIgnored > 0` |
| 8 | `unclosed_quote` | `warning` | End of input occurred inside an open quoted field; the incomplete trailing record is discarded and confidence is capped at `0.35` |
| 9 | `invalid_closing_quote` | `warning` | Text followed a closing quote before a delimiter or record terminator; recovery consumes it literally and confidence is capped at `0.35` |
| 10 | `mixed_quote_chars` | `warning` | Both `'` and `"` opened quoted fields; confidence is capped at `0.50` |
| 11 | `quote_not_observed` | `info` | No quoted field was observed; reported quote defaults to `"` |
| 12 | `escape_not_observed` | `info` | The winning escape style was not observed; reported escape defaults to `double` |
| 13 | `mixed_line_endings` | `warning` | More than one terminator style appears outside quoted fields |
| 14 | `no_line_ending` | `info` | No terminator appears outside quoted fields (`dialect.lineEnding === 'none'`) |
| 15 | `header_uncertain` | `warning` | `dialect.header === 'uncertain'` |

## Error reference

`detectDialect` throws the exported `CsvDialectError` (`name === 'CsvDialectError'`, `instanceof CsvDialectError === true`) only for unusable caller input. `message` is a plain English sentence and is not a stable contract.

| Code | Condition |
|---|---|
| `ERR_INVALID_INPUT` | `typeof input !== 'string'`, including `null`, `undefined`, numbers, arrays, plain objects, and `new String(...)` |
| `ERR_EMPTY_INPUT` | Zero non-whitespace characters after removing one leading U+FEFF: empty string, whitespace-only, BOM-only, or BOM plus whitespace. U+FEFF is never counted as whitespace by these gates. |
| `ERR_TOO_SHORT` | Exactly one non-whitespace character remains after removing one leading U+FEFF, for example `"a"`, `" a \n"`, or `"\uFEFFa"`. `"ab"` is the accepted two-character boundary. |

Content damage (unclosed quotes, invalid closing text, ragged rows, ties, single columns) never throws and never uses these codes. Passing a malformed argument to an adapter throws `TypeError`, not `CsvDialectError`.

## Tests, fixtures, and real-parser findings

- **Committed fixture suite:** 20 synthetic fixture files plus `fixtures/manifest.json` in `fixtures/`. `npm test` reports `committed fixture suite: 20/20 matched expected dialect/flags`.
- **Contract vectors:** tests assert vectors D01-D22 and E01-E08, plus invariants for determinism, confidence bounds, ambiguous/band consistency, cue order and severity, non-mutation, exact adapter keys, and the two-character input boundary.
- **Test commands:** `npm test` runs 96 tests with 0 failures on the pinned dependency set. `npm run test:bun` runs the same 96 tests under Bun 1.5.0 with 96 passed and 0 failed and prints the exact fixture-suite line. This is a fixture regression count, not a general accuracy percentage.
- **Real-parser tests:** pinned dev-only dependencies `csv-parse@7.0.3` and `papaparse@5.7.2` (with `@types/papaparse@5.5.3`) parse representative clean committed fixtures through `toCsvParseOptions` and `toPapaparseConfig` and assert record counts, column names, and values. Coverage includes comma, semicolon with comma decimals, tab, pipe with CRLF, BOM, quoted newline, CRLF with doubled-quote `""`, backslash-escaped quotes `\"`, quoted delimiter fields, headerless numeric rows, and a single-row sample with omitted newline options. A separate test verifies vectors D18 and D20 (single-quote dialects) parse cleanly in both pinned parsers with the active-quote escape mapping.
- **Pinned parser notes and limits:**
  - Doubled single-quote escaping (vectors D18 and D20): for a single-quote dialect (`quote: "'"`, `escape: "double"`), both adapters emit `escape: "'"` / `escapeChar: "'"` (the active quote). Using a literal `"` for this dialect fails: `csv-parse@7.0.3` rejects D20 (`'it''s, fine'`) with `Invalid Closing Quote`, and `papaparse@5.7.2` reports `InvalidQuotes` and leaves `it''s, fine` undecoded. With the active-quote mapping both parsers parse D18 into the three semicolon rows with `a;b`, `c;d`, and `e;f` as field content, and parse D20 into `id`/`note` rows `1` → `it's, fine`, `2` → `ok`, `3` → `yes`, with no errors. Double-quote dialects emit `"`, and backslash style emits one `\`.
  - Mixed line endings (vector D16, CRLF and LF): the adapters omit `record_delimiter` / `newline` for `mixed` as specified. On the pinned versions, `csv-parse@7.0.3` raises an inconsistent record length error and `papaparse@5.7.2` does not split the sample into its three records when the newline option is omitted. Single-record input with omitted newline options works in both parsers.
  - Trailing newline: the adapters intentionally add no `skip_empty_lines` / `skipEmptyLines` key. On the pinned versions, `papaparse@5.7.2` returns an extra empty row after a trailing newline, while `csv-parse@7.0.3` does not. The committed fixtures end without a trailing terminator.
  - Ragged rows (`18-ragged-rows.csv`) are a detector honesty case. `csv-parse@7.0.3` rejects the inconsistent row and Papa Parse reports `FieldMismatch` errors; the adapters add no relax or repair flags and do not rescue it.

## Package and repository layout

- `src/` TypeScript source: detector, adapters, structured error, public types.
- `dist/` built ESM JavaScript and `.d.ts` declarations, generated by `npm run build` and ignored by git.
- `test/` Node test-runner suites run through `tsx` (also executed by Bun via `test:bun`): vectors, fixtures, invariants, adapters, real-parser compatibility, and package hygiene. `test/types/` holds the TypeScript consumer and its `NodeNext`/`Bundler` configs, excluded from the root `tsconfig.json`.
- `demo/quickstart.mjs` offline demo run by `npm run demo` or `npm run demo:bun`.
- `fixtures/` exactly 20 fixture files plus `manifest.json`.
- `docs/` API specification and architecture decision records for detection and Bun/TypeScript support.
- Scripts: `npm run typecheck`, `npm run build`, `npm test` (builds first), `npm run demo` (builds first), `npm run test:bun`, `npm run demo:bun`, and `npm run test:types`; the three Bun/type scripts also work through `bun run <name>` and build `dist` first. `prepack` builds `dist`, and `prepublishOnly` runs typecheck and tests.
- Packaging: npm package `csv-dialect` with `"files": ["dist"]`, `exports` and `types` pointing into `dist/`, no runtime `dependencies`, and MIT license. Dev dependencies are pinned exact versions in `package.json` and `package-lock.json`.

## Documentation

- [CHANGELOG.md](https://github.com/afrizaldm/csv-dialect/blob/main/CHANGELOG.md): release notes and version history.
- [docs/api.md](https://github.com/afrizaldm/csv-dialect/blob/main/docs/api.md): exact exports, result fields, scoring rules, adapter mapping, and test vectors D01-D22 / E01-E08.
- [docs/adr/0001-detection-contract.md](https://github.com/afrizaldm/csv-dialect/blob/main/docs/adr/0001-detection-contract.md): detection contract and its trade-offs.
- [docs/adr/0002-runtime-and-typescript-support.md](https://github.com/afrizaldm/csv-dialect/blob/main/docs/adr/0002-runtime-and-typescript-support.md): Bun and TypeScript support decision (engines, scripts, consumer checks).

## License

MIT. See [LICENSE](LICENSE).
