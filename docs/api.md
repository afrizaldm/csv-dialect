# csv-dialect 0.1.1 public API and detection specification

This document is the reference for the public API, detection rules, adapter mappings, and test vectors of `csv-dialect` 0.1.1. It is the normative companion to [ADR 0001](adr/0001-detection-contract.md). Runtime and TypeScript support are summarized in section 7 and [ADR 0002](adr/0002-runtime-and-typescript-support.md).

Normative words: **must**, **must not**, **should**. Values in the tables are contract targets for the implementation and tests, not measured accuracy claims. The committed test suite checks these vectors and real-parser mappings; see [README](../README.md#tests-fixtures-and-real-parser-findings).

## 1. Exports and signatures

Package root exports only these runtime values (named ESM exports, no default export):

```ts
export function detectDialect(input: string): DetectionResult;

export function toCsvParseOptions(detection: DetectionResult): CsvParseOptions;

export function toPapaparseConfig(detection: DetectionResult): PapaparseConfig;

export class CsvDialectError extends Error {
  readonly code: CsvDialectErrorCode;
  constructor(code: CsvDialectErrorCode, message: string);
}

export type CsvDialectErrorCode = 'ERR_INVALID_INPUT' | 'ERR_EMPTY_INPUT' | 'ERR_TOO_SHORT';

export interface DetectionResult {
  dialect: Dialect;
  confidence: number;          // 0..0.99, rounded to 3 decimals; never 1.0
  band: ConfidenceBand;
  ambiguous: boolean;          // invariant: ambiguous === (confidence <= 0.50) === (band === 'low')
  candidates: Candidate[];     // ranked, displayed winner first; [] when no delimiter has evidence
  cues: Cue[];                 // canonical order, section 3.6
  diagnostics: Diagnostics;
}

export interface Dialect {
  delimiter: Delimiter;
  quote: QuoteChar;
  escape: EscapeStyle;
  bom: boolean;
  lineEnding: LineEnding;
  header: HeaderState;         // 'present' | 'absent' | 'uncertain'
}

export type Delimiter = ',' | ';' | '\t' | '|';
export type QuoteChar = '"' | "'";
export type EscapeStyle = 'double' | 'backslash';
export type LineEnding = 'crlf' | 'lf' | 'cr' | 'mixed' | 'none';
export type HeaderState = 'present' | 'absent' | 'uncertain';
export type ConfidenceBand = 'low' | 'medium' | 'high';

export interface Candidate {
  delimiter: Delimiter;
  score: number;               // raw modal-width consistency k/n, rounded to 3 decimals
  modalFieldCount: number;     // >= 2
  matchingRecords: number;     // k
  records: number;             // n
}

export interface Cue {
  code: CueCode;
  severity: 'info' | 'warning';
  message: string;             // English text; tests assert code and severity, not message
}

export type CueCode =
  | 'bom_detected'
  | 'no_delimiter_evidence'
  | 'ambiguous_delimiter'
  | 'decimal_comma_suspected'
  | 'single_record'
  | 'inconsistent_field_counts'
  | 'blank_rows_ignored'
  | 'unclosed_quote'
  | 'invalid_closing_quote'
  | 'mixed_quote_chars'
  | 'quote_not_observed'
  | 'escape_not_observed'
  | 'mixed_line_endings'
  | 'no_line_ending'
  | 'header_uncertain';

export interface Diagnostics {
  records: number;             // n: complete non-blank records inspected in the winning parse
  consistentRecords: number;   // k: records whose field count equals modalFieldCount
  irregularRecords: number;    // n - k
  modalFieldCount: number;     // 0 when n === 0
  blankRecordsIgnored: number; // zero-character records skipped
  quoteObserved: boolean;      // at least one quoted field opened in the winning parse
  escapeObserved: boolean;     // winning escape style was actually seen
  mixedQuoteChars: boolean;    // both ' and " opened quoted fields
  unclosedQuote: boolean;
  invalidClosingQuote: boolean;
  headerSignals: {
    headerLikeColumns: number;
    dataLikeColumns: number;
    neutralColumns: number;
    comparedRows: number;      // aligned data rows compared with the first record
  };
}

export interface CsvParseOptions {
  bom: boolean;
  delimiter: Delimiter;
  quote: QuoteChar;
  escape: QuoteChar | '\\';
  record_delimiter?: '\r\n' | '\n' | '\r';
  columns: boolean;
}

export interface PapaparseConfig {
  delimiter: Delimiter;
  newline?: '\r\n' | '\n' | '\r';
  quoteChar: QuoteChar;
  escapeChar: QuoteChar | '\\';
  header: boolean;
}
```

Behaviour:

- `detectDialect` is synchronous, pure, deterministic, and does no I/O, network, or logging. The same input always returns a deeply equal result. It has no options parameter in 0.1.1; the caller chooses the sample.
- A successful call returns one `DetectionResult` shape with no wrapper flag and no failure union. Header tri-state lives in `dialect.header`. Stop cases throw and return no result object.
- **Stop outcome:** `detectDialect` throws `CsvDialectError` only for unusable caller input (section 2). Content-level trouble such as unclosed quotes, ragged rows, ties, single column, or an unclear header returns a normal `DetectionResult` with cues, never an exception. An unreliable dialect has `ambiguous: true`; header uncertainty alone does not make the dialect ambiguous.
- `CsvDialectError` is the single exported error class. `name` is `'CsvDialectError'`, `instanceof CsvDialectError` must hold, `code` is the stable typed union, and `message` is a non-empty plain English sentence that is not a stable contract. No logging.
- **Adapters map only.** Both adapters read only `detection.dialect`, return a fresh plain object on every call, never mutate the detection result, never re-run detection, never import `csv-parse` or `papaparse` at runtime, and never log. Valid `DetectionResult` values, including ambiguous, low-confidence, or uncertain-header ones, always produce options and never throw `CsvDialectError`. A malformed adapter argument is rejected by a separate runtime guard that throws `TypeError` (section 4), never a `CsvDialectError` input code.
- No runtime dependencies are imported. `CsvParseOptions` and `PapaparseConfig` are local structural types.

## 2. Input gates (Stop outcome throws)

Gates run in this order. `input` is checked at runtime with `typeof input === 'string'`. Let **gate whitespace** mean characters matched by JavaScript `\s` (spaces, tabs, line terminators, Unicode spaces) **except U+FEFF**; U+FEFF is never counted as whitespace by these gates.

| Order | Condition | Outcome |
|---|---|---|
| 1 | `typeof input !== 'string'` (including `null`, `undefined`, numbers, arrays, plain objects, `new String('a,b')`) | throw `CsvDialectError` with `code: 'ERR_INVALID_INPUT'`; return no result |
| 2 | Remove exactly one leading U+FEFF if present. Count characters other than gate whitespace in the remainder. Count is `0` (empty, whitespace-only, BOM-only, or BOM plus whitespace) | throw `CsvDialectError` with `code: 'ERR_EMPTY_INPUT'`; return no result |
| 3 | Count of non-whitespace characters in the remainder is `1` | throw `CsvDialectError` with `code: 'ERR_TOO_SHORT'`; return no result |

- The minimum is **two non-whitespace characters after removing the leading BOM**. `"a"`, `" a \n"`, and `"\uFEFFa"` throw `ERR_TOO_SHORT`. `"ab"`, `"a,"`, and `"\uFEFFab"` pass the gates and are analysed normally (E06 pins the two-character boundary).
- Empty, whitespace-only, BOM-only, and BOM-plus-whitespace inputs throw `ERR_EMPTY_INPUT`, never `ERR_TOO_SHORT`: gate 2 runs before gate 3.
- Stop cases never return a `DetectionResult` and never use a failure result flag.
- BOM for accepted input: only U+FEFF at index 0 counts, and exactly one leading mark is stripped for analysis. Detection never rewrites the caller's string. `dialect.bom` is `true` only when that leading mark was present. A U+FEFF elsewhere, or a second leading U+FEFF after the first is removed, is ordinary data and counts as a non-whitespace character for gate counting.

## 3. Detection rules

### 3.1 Tentative parse for one configuration

A configuration is a pair `(d, e)`: delimiter `d` in `, ; \t |` and escape style `e` in `double`, `backslash`. There are 8 configurations. Each is parsed independently over the BOM-stripped content with one linear state machine, with no backtracking-prone regular expressions and no raw line splitting. This parse is internal; no parsed rows are exported.

**Record terminator (outside quotes).** `\r\n` is one CRLF terminator. A lone `\r` is CR; a lone `\n` is LF. Record terminators inside a quoted field are field content, not record boundaries. A backslash never escapes a record terminator.

**Field and quote rules.**

- A field starts at record start or immediately after delimiter `d`. Spaces are never trimmed and are not skipped before a quote.
- At field start, a character `"` or `'` opens a quoted field with that character as its active quote `q`. Any other character starts an unquoted field.
- Inside an unquoted field, delimiter and record terminators end the field or record. Quote characters are literal data and never raise an issue. Apostrophes inside unquoted text such as `O'Brien` are therefore never quoting evidence.
- Inside a quoted field, delimiter and record-terminator characters are literal content. Newlines inside quotes do not end the field or count as record terminators.
- When `e === 'double'`: backslash is literal. Inside quotes, two consecutive active quotes `qq` are one literal `q` and count as doubled-quote evidence; a single `q` closes the quoted field.
- When `e === 'backslash'`: inside quotes, backslash followed by the active quote `q` is one literal `q` and counts as backslash-quote evidence; backslash followed by backslash is one literal backslash. A backslash before any other character is a literal backslash. Doubled quotes are not special in this configuration: the first `q` closes the field and the second is handled by the after-quote rule.
- After closing quote: the next character must be delimiter `d`, a record terminator, or EOF. Any other character (including a space) sets `invalidClosingQuote = true` once and enters recovery: that character and following characters are consumed literally until the next delimiter `d` or record terminator ends the field or record. Recovery never reopens quoting in that field.
- EOF while inside a quoted field sets `unclosedQuote = true`. The current record is incomplete and **must be discarded** from record statistics, field counts, and header analysis. EOF while unquoted or after a closing quote finalizes the current field and record. EOF at a fresh record start (input ended with a record terminator, including after a trailing blank line) creates no record.
- A **blank record** is a record terminated by a record terminator when zero characters were consumed for it: no field content, no delimiter, no quote. It is ignored for scoring and counted in `blankRecordsIgnored`. A line with spaces is not blank; it is a one-field record. There is no phantom blank record after a final trailing terminator.
- Terminator kinds outside quotes are tallied across the whole parse, including terminators of blank records and the terminator that ends the last record. A terminator inside a quoted field is not tallied.
- For every delimiter occurrence `d` consumed outside quotes in a complete non-blank record, the scanner notes whether the raw characters immediately before and after it are both ASCII digits `0-9`. These notes are used only by the decimal-comma guard (section 3.3).

**Facts retained for one configuration:**

- field counts of complete non-blank records, plus decoded field text for header analysis (section 3.7);
- `blankRecordsIgnored`, `records`, `consistentRecords`, `irregularRecords`, `modalFieldCount`;
- total opened quoted fields per quote character (`"` and `'`), counted even if the field is later discarded as unclosed; `quoteObserved` is true when the total is above zero;
- whether doubled-quote evidence or backslash-quote evidence occurred inside quoted fields;
- booleans `unclosedQuote` and `invalidClosingQuote`; `clean = !unclosedQuote && !invalidClosingQuote`;
- outside-quote delimiter occurrences and their digit-neighbour notes for modal-width complete records.

### 3.2 Fit score for one configuration

Use the complete non-blank records (`records = n`).

1. If `n === 0`: `modalFieldCount = 0`, `matchingRecords = 0`, `fit = 0`.
2. Otherwise pick `modalFieldCount = m` as the most frequent field count. Tie between counts: choose the larger field count. Let `k` be the number of records whose field count equals `m`.
3. `fit = 0` when `m < 2` (no delimiter evidence). Otherwise `fit = k / n`.

`fit` comparisons **must use the exact ratio `k/n`** (for example cross-multiplication), not rounded decimals. Displayed `Candidate.score` is `round3(fit)`.

### 3.3 Choosing configuration, delimiter, and decimal-comma guard

Within one delimiter `d`, choose between `e = 'double'` and `e = 'backslash'` by this key, descending:

1. higher `fit`;
2. `clean` before not clean;
3. `'double'` before `'backslash'`.

Rank the four delimiters' chosen configurations by this key, descending:

1. higher `fit`;
2. `clean` before not clean;
3. delimiter priority: `,` before `;` before `\t` before `|`.

The top entry is the initial winner. Then apply the decimal-comma guard:

- Define `commaExplainedByDecimals` from the comma candidate's chosen configuration: it is true when its `modalFieldCount >= 2` and **every** delimiter comma occurrence outside quotes in its modal-width complete records has ASCII digits on both immediate raw neighbours. Data rows split at `1,23` qualify; ordinary comma CSV with commas between letters or after spaces does not.
- Define `hasDecimalCommaField(config)` as: at least one decoded field of a complete non-blank record in that configuration matches `/^[+-]?\d+,\d+$/`.
- **Display tie preference (headerless decimal grid and similar).** If the initial winner is the comma candidate, and there exists a clean non-comma candidate whose `fit` equals the comma `fit` exactly and for which `hasDecimalCommaField` is true, and `commaExplainedByDecimals` is true, then the displayed winner becomes the highest-priority such clean non-comma candidate (`;`, then `\t`, then `|`). Both candidates remain in `candidates`; the tie is **not** converted into confidence.
- Otherwise the initial winner stays displayed.

The displayed winner supplies `dialect.delimiter`, `dialect.escape` (the winning configuration's `e`), all diagnostics, and the parse used for line endings and header analysis. `candidates` contains every delimiter whose chosen configuration has `fit > 0`. The displayed winner is `candidates[0]`; remaining candidates follow by `fit` descending, then delimiter priority. Each entry carries that delimiter's `n`, `k`, `m`, `fit`, and `delimiter` from its chosen configuration.

If no delimiter has `fit > 0`: `candidates` is empty, `dialect.delimiter = ','`, `dialect.escape = 'double'`, and diagnostics plus line ending and header analysis come from the `(d = ',', e = 'double')` parse. `dialect.quote` still follows section 3.5, so quoted single-column input reports its observed quote.

### 3.4 Confidence, bands, and ambiguity

Compute an effective competitor fit for confidence:

- Let the displayed winner's raw fit be `fitW`.
- For every other candidate, start with its raw fit. **Discount the comma candidate to 0** only when all of these hold: the displayed winner is not comma; the comma candidate exists with `fitComma < fitW` (strict); `commaExplainedByDecimals` is true; and `hasDecimalCommaField(winner)` is true. This prevents a header-present semicolon sample with comma decimals from becoming ambiguous just because it has many rows of decimal numbers.
- Let `fitS` be the maximum effective fit among the other candidates, or `0` when there is none.

```text
MARGIN = 0.25
MAX_CONFIDENCE = 0.99
if candidates is empty:
  margin = 0
  raw = 0
else:
  gap    = fitW - fitS                         // exact ratio arithmetic for comparisons
  margin = min(1, gap / MARGIN)
  support = min(1, n / 2)                      // n = displayed winner's records
  raw = fitW * margin * support
  if gap < MARGIN: raw = min(raw, 0.5)         // near-tie stays at or below top of low band

cap = MAX_CONFIDENCE
if unclosedQuote === true or invalidClosingQuote === true: cap = min(cap, 0.35)
if mixedQuoteChars === true: cap = min(cap, 0.50)

confidence = round3(min(raw, cap, MAX_CONFIDENCE))
round3(x)  = Math.round(x * 1000) / 1000
band       = confidence <= 0.50 ? 'low' : confidence < 0.80 ? 'medium' : 'high'
ambiguous  = confidence <= 0.50                // invariant: ambiguous === (band === 'low')
```

- Bands are computed from the **rounded** confidence: `low` when `confidence <= 0.50`; `medium` when `confidence > 0.50` and `confidence < 0.80`; `high` when `confidence >= 0.80`. Boundary values pin this: `0.5` is low, `0.501` and `0.799` are medium, `0.8` and `0.99` are high.
- `ambiguous: true` always means `low` and `confidence <= 0.50`; `ambiguous: false` always means medium or high. The invariant is `ambiguous === (confidence <= 0.50) === (band === 'low')`, so the three fields cannot disagree.
- The upper cap is `0.99`, so confidence is in `0..0.99`, rounded to three decimals, and never `1.0`. A fully consistent clean winner with a clear margin reaches raw `1.0` and reports `0.99` / `high` / `ambiguous: false`.
- `gap < MARGIN`, `gap === MARGIN`, and ratio equality comparisons **must use exact rational arithmetic** when deciding near-tie and tie; decimals are only for the reported numbers. With `fitW = k/n` and `fitS = k2/n2`, `gap >= 1/4` is exactly `4 * (k*n2 - k2*n) >= n*n2`; when `fitS = 0`, take `k2 = 0, n2 = 1` so the test is `4*k >= n`.
- Consequences by construction: one complete record has `support = 0.5`, so its raw score is at most `0.5` (`low`, `ambiguous: true`; D11 is exactly `0.5`). Two or more clean, consistent records with a strict win gap of at least `0.25` reach raw `1.0`, capped to `0.99` (`high`, `ambiguous: false`). Any gap below `0.25` is a near-tie and cannot leave the low band. An exact tie gives `gap = 0`, raw `0`, confidence `0`.
- **High-band rule:** a `high` band (`confidence >= 0.80`) is valid only with at least two structurally consistent records and a clear margin (`gap >= 0.25`). The formula enforces this: reaching `>= 0.80` requires `n >= 2`, `consistentRecords >= 2`, `support = 1`, `margin = 1`, and no quote cap. A single row, a near-tie, or a quote cap can never be high. D10 has `n = 7`, `k = 6`, `gap = 6/7 >= 0.25`, `confidence = 0.857`; it is legitimately `high` / `ambiguous: false`, and cue `inconsistent_field_counts` still fires.
- `confidence` measures the lexical dialect and delimiter fit only. Header uncertainty, blank rows, BOM, line-ending kind, and unobserved default quote/escape do not enter the formula; they are reported through `dialect.header`, diagnostics, and cues. Ragged rows affect `fit`; malformed or mixed quoting affect it through the caps.

### 3.5 Derived lexical fields

- **delimiter**: displayed winner's `d`.
- **quote**: count opened quoted fields per character in the displayed winner's parse, including the discarded incomplete record if any. If neither `"` nor `'` opened a field, `quote = '"'` and `quoteObserved = false`. Otherwise `quote` is the character with more opens; ties go to `"`. `mixedQuoteChars = true` when both counts are positive.
- **escape**: displayed winner's `e`. `escapeObserved = true` only when the winning parse actually saw that style's evidence: doubled active quote for `'double'`, backslash before the active quote for `'backslash'`. When no escape occurs, clean ties go to `'double'`, so the default is `'double'`.
- **bom**: section 2.
- **lineEnding**: from terminator kinds seen outside quotes in the displayed winner's parse. None seen: `'none'`. Only CRLF: `'crlf'`. Only LF: `'lf'`. Only CR: `'cr'`. More than one kind: `'mixed'`. A CRLF sequence is never counted as CR plus LF.
- **header**: tri-state `'present' | 'absent' | 'uncertain'` inside `dialect`, from section 3.7; independent of `confidence` and `ambiguous`.
- **confidence / band / ambiguous**: section 3.4.

### 3.6 Cues

`cues` is ordered as in this table. `code` and `severity` are stable; `message` is explanatory English only.

| Order | Code | Severity | Fires when |
|---|---|---|---|
| 1 | `bom_detected` | info | `dialect.bom === true` |
| 2 | `no_delimiter_evidence` | warning | `candidates.length === 0` (single column, plain text, or quoted single-column fields with no delimiter outside quotes) |
| 3 | `ambiguous_delimiter` | warning | `candidates.length >= 2` and effective `gap < 0.25` (section 3.4) |
| 4 | `decimal_comma_suspected` | info | `dialect.delimiter !== ','` and `hasDecimalCommaField(winner)` is true |
| 5 | `single_record` | warning | `diagnostics.records === 1` |
| 6 | `inconsistent_field_counts` | warning | `diagnostics.irregularRecords > 0` |
| 7 | `blank_rows_ignored` | info | `diagnostics.blankRecordsIgnored > 0` |
| 8 | `unclosed_quote` | warning | `diagnostics.unclosedQuote === true` |
| 9 | `invalid_closing_quote` | warning | `diagnostics.invalidClosingQuote === true` |
| 10 | `mixed_quote_chars` | warning | `diagnostics.mixedQuoteChars === true` |
| 11 | `quote_not_observed` | info | `diagnostics.quoteObserved === false` |
| 12 | `escape_not_observed` | info | `diagnostics.escapeObserved === false` |
| 13 | `mixed_line_endings` | warning | `dialect.lineEnding === 'mixed'` |
| 14 | `no_line_ending` | info | `dialect.lineEnding === 'none'` |
| 15 | `header_uncertain` | warning | `dialect.header === 'uncertain'` |

**`ambiguous_delimiter` consistency:** the cue fires exactly when at least two candidates exist and the effective top gap is below `0.25`. That condition clamps `raw` to at most `0.50`, so `confidence <= 0.50`, `ambiguous === true`, and `band === 'low'`. Therefore `ambiguous_delimiter` can never fire when `ambiguous: false`. The converse does not hold: `ambiguous: true` from a single row, damaged or mixed quotes, or another low-confidence reason does not by itself fire `ambiguous_delimiter`. It is a near-tie cue, not a synonym for ambiguity.

`Diagnostics` values are exactly the displayed winner's parse facts. `irregularRecords = records - consistentRecords`; when `records === 0`, `modalFieldCount = 0`, `consistentRecords = 0`, `irregularRecords = 0`. `quoteObserved`, `mixedQuoteChars`, and `escapeObserved` are section 3.5.

### 3.7 Header heuristic (`dialect.header`) and its limits

Header analysis runs on the decoded field strings of the displayed winner's parse, trimmed with `String.prototype.trim()`. A value is **typed** when it matches one of:

- number: `/^[+-]?\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?$/`
- ISO date or date-time: `/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/`
- boolean: `/^(?:true|false)$/i`

Procedure:

1. If there are fewer than 2 complete non-blank records, or no later record has the same field count as the first record: `dialect.header = 'uncertain'`; all four `headerSignals` counts are 0.
2. Otherwise the **aligned data rows** are the complete non-blank records after the first whose field count equals the first record's field count. `comparedRows` is their count.
3. Score each column of the first record independently. Let `h` be the trimmed first-row cell. Let `nonEmpty` be the non-empty trimmed cells of that column across aligned data rows. If `nonEmpty` is empty, the column is neutral (0). Otherwise let `typedFrac` be the share of `nonEmpty` that are typed.
   - `+1` (header-like) when `h` is non-empty, `h` is not typed, `h` contains at least one Unicode letter (`/\p{L}/u`), and `typedFrac >= 0.6`.
   - `-1` (data-like) when `h` is typed and `typedFrac >= 0.6`.
   - `0` (neutral) otherwise.
4. `headerLikeColumns`, `dataLikeColumns`, `neutralColumns` count `+1`, `-1`, and `0` columns. Decide:
   - if `headerLikeColumns > 0` and `dataLikeColumns > 0`: conflicting signals, `dialect.header = 'uncertain'`;
   - else if `dataLikeColumns > 0`: first row already looks like data, `dialect.header = 'absent'`;
   - else if `headerLikeColumns > 0`: `dialect.header = 'present'` only when every first-row cell is non-empty and all first-row cells are distinct after trimming (no duplicates); an empty or duplicate first-row cell makes it `'uncertain'`;
   - else (all columns neutral): `dialect.header = 'uncertain'`.

Honest limits (these are expected behaviour, not bugs):

- The heuristic only detects type contrast (text label over numeric/ISO-date/boolean data, or first row matching typed data) plus first-row sanity. It has no keyword list, no locale knowledge, and no semantic model.
- All-text tables usually return `'uncertain'`. So do single-column text tables such as `name\nAlice\nBob`, tables with duplicate or empty first-row cells, and tables where some columns signal header and others signal data (conflicting).
- Typed headers such as year columns (`2024,2025` over numeric data) are scored data-like and can yield `'absent'`. Currency symbols, percent signs, `DD/MM/YYYY` dates and localized numbers with thousands separators are not typed and give neutral columns.
- A single aligned data row is enough to yield `'present'` or `'absent'`; with few rows the verdict is weak. Ragged rows whose width differs from the first row are ignored for header comparison.
- `dialect.header` is a hint for parser options, never a truth claim. It never changes `confidence` or `ambiguous`. When `'uncertain'`, cue `header_uncertain` fires and adapters map it to `columns: false` / `header: false`.

### 3.8 Edge-case outcomes

| Situation | Contract outcome |
|---|---|
| Clear sample, one delimiter fits all rows, at least 2 complete records, clean, gap >= 0.25 | Winning delimiter; raw 1 capped to `0.99`, `high`, `ambiguous: false` |
| Exact tie or near tie between top delimiters (gap < 0.25) | Higher ranked candidate is displayed but confidence is capped at <= 0.50, `low`, `ambiguous: true`, cue `ambiguous_delimiter` (never fires with `ambiguous: false`); smaller gaps reduce confidence further; exact tie gives 0; both listed |
| One complete record only (for example `a,b,c`) | Best-fitting delimiter chosen as usual; support 0.5 gives confidence <= 0.5 (D11 is exactly 0.5), `low`, `ambiguous: true`, cue `single_record`; `dialect.header: 'uncertain'`; no `ambiguous_delimiter` unless there is also a near-tie with a second candidate |
| Two or more consistent records, clean, strict gap >= 0.25 | Confidence `0.99`, `high`, `ambiguous: false`; header judged from aligned data rows |
| CSV one column / plain text / quoted single-column fields with no delimiter evidence outside quotes | `candidates: []`, fallback delimiter `,`, default quote/escape unless quoting was observed, confidence 0, `low`, `ambiguous: true`, cue `no_delimiter_evidence`; a quoted single-column file such as `"Doe, John"` stays single-column because commas inside quotes are content (D22 reports `quoteObserved: true`) |
| Header-present semicolon CSV with decimal commas (`name;amount\ncoffee;1,23`) | Semicolon rows keep consistent width; comma splits digit-comma-digit decimal tokens and has lower fit. Winner semicolon; comma's effective competitor fit is discounted to 0, so raw 1 gives confidence `0.99` `high`, `ambiguous: false`; cue `decimal_comma_suspected` |
| Headerless decimal grid (`1,23;4,56\n7,89;1,01`) | Comma and semicolon both fit every row cleanly (fit 1). By comma priority alone the tie would show comma; the display tie preference instead selects clean semicolon because comma's splits are all between digits and semicolon has decimal-comma fields. Both candidates remain. Tie gap is 0, confidence 0, `low`, `ambiguous: true`, cues `ambiguous_delimiter` and `decimal_comma_suspected`. Comma is never chosen in the high band |
| Delimiter or escape characters inside quoted fields, quoted newlines | Ignored as structure inside the quoted field; field counts and record counts come from the state machine, not physical line splitting. Line endings inside quotes are not tallied |
| Doubled quote (`""` or `''`) inside a quoted field | Clean under `double`; `escape = 'double'`, `escapeObserved = true` when the doubled config wins. Adapters map doubled style to the active quote character (`dialect.quote`: `"` or `'`), matching the quote that is doubled |
| Backslash-escaped quote (`\"`) | `double` config usually flags invalid closing text; `backslash` config parses cleanly with equal or higher fit and wins; `escape = 'backslash'`, `escapeObserved = true`. A trailing backslash before a closing quote is literal in `double`; backslash never escapes a newline |
| Leading BOM | Stripped before analysis only; `bom = true`, cue `bom_detected`; does not change confidence or other fields; never reaches a header name |
| Empty line, including consecutive, internal, or trailing terminator | Zero-character record ignored; `blankRecordsIgnored` increments; no irregular row; no phantom record after a final terminator. Adapters add no skip option; parser default handling of blank lines is the caller's concern |
| Whitespace-only line | Not blank; it is a one-field record, so in a multi-column file it is an irregular row and lowers fit. A whole input that is only whitespace fails gate 2 with `ERR_EMPTY_INPUT` |
| Inconsistent column widths / ragged rows | Per-row consistency lowers `fit`; cue `inconsistent_field_counts`; still low/`ambiguous: true` if the resulting confidence is <= 0.50, otherwise `high` is allowed at >= 0.80 when at least two records are consistent and the margin is clear (D10 is `0.857` high with `ambiguous: false` and the cue stays). Adapters add no relax/repair flag |
| Unclosed quote at EOF | Normal result, incomplete trailing record discarded, `unclosedQuote = true`, cue `unclosed_quote`, confidence capped at 0.35 (`low`, `ambiguous: true`). Never throws |
| Text after a closing quote before delimiter/terminator | `invalidClosingQuote = true`, cue `invalid_closing_quote`, recovery consumes literal text until delimiter/terminator, confidence capped at 0.35 (`low`, `ambiguous: true`) |
| Both `'` and `"` open quoted fields | Parsed per field, `mixedQuoteChars = true`, cue `mixed_quote_chars`, confidence capped at 0.50 (`low`, `ambiguous: true`), reported quote is the more frequent opener with `"` winning ties |
| Literal quote mid-field (for example `5" pipe`, `O'Brien`) | Treated as literal data, no quote issue, no penalty. A leading apostrophe at a field start (for example a field starting `'90s`) is indistinguishable from an opening quote and may be flagged unclosed |
| CRLF, LF, CR, or any mixture outside quotes | `crlf`, `lf`, `cr`, or `mixed`; cue `mixed_line_endings` for `mixed`. A single record with no terminator gives `none` and cue `no_line_ending` |
| Clear dialect, unclear header | Confidence and `ambiguous` unchanged (can be `0.99` high with `ambiguous: false`); `dialect.header: 'uncertain'`, cue `header_uncertain`; adapters return `columns: false` / `header: false` |
| Input not a string | Throws `CsvDialectError` with `code: 'ERR_INVALID_INPUT'`; never returns a result |
| Empty, whitespace-only, or only BOM / BOM plus whitespace | Throws `CsvDialectError` with `code: 'ERR_EMPTY_INPUT'`; never returns a result |
| Fewer than 2 non-whitespace characters after removing one leading BOM | Throws `CsvDialectError` with `code: 'ERR_TOO_SHORT'`; never returns a result. `"ab"` passes the boundary (E06) |
| Ambiguous or low-confidence result passed to an adapter | Adapter returns options normally; it does not throw, mutate the result, or add repair options |
| Non-result or malformed argument passed to an adapter | Adapter runtime shape guard throws `TypeError`, not `CsvDialectError`; this is separate from `detectDialect` input errors (section 4) |

## 4. Adapter mapping

Both adapters read only `detection.dialect`, return a fresh plain object on every call, never mutate the detection object, and never throw `CsvDialectError` for a valid `DetectionResult`. Optional keys listed as "omitted" **must be absent**, not present with `undefined`, so deep-equality tests are stable. They enable no relax, repair, skip, trim, or typing options. For doubled style, `escape` / `escapeChar` is the active quote character (`dialect.quote`), so its TypeScript type is `QuoteChar | '\\'`; backslash style emits one backslash character.

**Runtime guard for invalid arguments.** Before mapping, each adapter verifies the argument shape it reads: the argument is a non-null object with a non-null `dialect` object, `dialect.delimiter` is one of `, ; \t |`, `dialect.quote` is `"` or `'`, `dialect.escape` is `double` or `backslash`, `dialect.bom` is a boolean, `dialect.lineEnding` is one of `crlf | lf | cr | mixed | none`, and `dialect.header` is one of `present | absent | uncertain`. If not, it throws a native `TypeError` with a non-empty message instead of returning an object. `TypeError` is not a `CsvDialectErrorCode`, is not a Stop input code, and is never thrown for any result returned by `detectDialect`. The guard does not require or inspect unrelated result fields such as `confidence`, `cues`, or `diagnostics`.

```ts
export interface CsvParseOptions {
  bom: boolean;
  delimiter: Delimiter;
  quote: QuoteChar;
  escape: QuoteChar | '\\';
  record_delimiter?: '\r\n' | '\n' | '\r';
  columns: boolean;
}

export interface PapaparseConfig {
  delimiter: Delimiter;
  newline?: '\r\n' | '\n' | '\r';
  quoteChar: QuoteChar;
  escapeChar: QuoteChar | '\\';
  header: boolean;
}
```

### 4.1 `toCsvParseOptions` (csv-parse)

| Key | Value | Notes |
|---|---|---|
| `bom` | `detection.dialect.bom` | Boolean `true` when the sample starts with U+FEFF, `false` otherwise. csv-parse `bom: true` detects and excludes the BOM if present; `false` is the parser default |
| `delimiter` | `detection.dialect.delimiter` | One-character string, including `'\t'` |
| `quote` | `detection.dialect.quote` | `'"'` or `"'"` |
| `escape` | `detection.dialect.escape === 'backslash' ? '\\' : detection.dialect.quote` | One-character string. Doubled-quote style maps to the active quote character: `"` when `detection.dialect.quote` is `"`, and `'` when it is `'` (D18 default double and D20 observed double both use `'`). Backslash style maps to one backslash character. The doubled-style value is described in section 4.3 |
| `record_delimiter` | `'crlf'` → `'\r\n'`; `'lf'` → `'\n'`; `'cr'` → `'\r'`; `'mixed'` or `'none'` → key omitted | Omitted lets csv-parse auto-discover; mixed has no documented single value. A single-record input needs no delimiter |
| `columns` | `detection.dialect.header === 'present'` | `true` only when `dialect.header === 'present'`; `false` for `'absent'` and `'uncertain'` (safe fallback, documented in JSDoc/README) |

Exactly these keys are returned. No other keys are emitted: adapters map syntax only and never enable relax, repair, skip, trim, cast, comment, raw, info, handler, or stream options.

### 4.2 `toPapaparseConfig` (Papa Parse)

| Key | Value | Notes |
|---|---|---|
| `delimiter` | `detection.dialect.delimiter` | One-character string, including `'\t'` |
| `newline` | `'crlf'` → `'\r\n'`; `'lf'` → `'\n'`; `'cr'` → `'\r'`; `'mixed'` or `'none'` → key omitted | Leave blank to auto-detect; an explicit value must be `\r`, `\n`, or `\r\n`. There is no mixed value |
| `quoteChar` | `detection.dialect.quote` | `'"'` or `"'"` |
| `escapeChar` | `detection.dialect.escape === 'backslash' ? '\\' : detection.dialect.quote` | One-character string. Doubled-quote style maps to the active quote character: `"` when `detection.dialect.quote` is `"`, and `'` when it is `'` (D18 and D20 use `'`). Backslash style maps to one backslash character. The doubled-style value is described in section 4.3 |
| `header` | `detection.dialect.header === 'present'` | `true` only when `dialect.header === 'present'`; `false` for `'absent'` and `'uncertain'` (safe fallback, documented) |

Exactly these keys are returned. In particular Papa config **never** contains a `bom` key (Papa Parse 5.7.2 has no BOM option and strips a leading U+FEFF itself), and no relax, repair, skip, typing, comment, preview, worker, transform, or callback options. The adapter name is `toPapaparseConfig`, not `toPapaparseOptions`.

### 4.3 Sources and verification

Option names and shapes were checked against the published types and source files for `csv-parse@7.0.3`, `papaparse@5.7.2`, and `@types/papaparse@5.5.3`, and against the official documentation at https://csv.js.org/parse/options/ and https://www.papaparse.com/docs. The option key sets in sections 4.1 and 4.2 follow those definitions.

For doubled-quote style, the adapters emit the active quote character (`escape` / `escapeChar` = `detection.dialect.quote`). This matches doubled-quote semantics: `"` for double-quote dialects and `'` for single-quote dialects like D18 and D20. Backslash style emits one backslash. Using a literal `"` for a single-quote dialect fails in the pinned parsers: `csv-parse@7.0.3` rejects D20 (`'it''s, fine'`) with `Invalid Closing Quote`, and `papaparse@5.7.2` reports `InvalidQuotes` and leaves the field undecoded. With the active-quote mapping, both parsers parse D18 into the expected three semicolon rows and D20 into the expected `id`/`note` rows including `it's, fine`, with no errors. These results cover only the pinned parser versions and vectors exercised; ragged or malformed fixtures are detector honesty cases and are not rescued by adapter options.

## 5. Test vectors

All input cells are JSON string literals: decode `\n`, `\r\n`, `\r`, `\t`, `\u007C` (pipe), `\uFEFF`, `\"`, and `\\` as usual. Every vector below is a `DetectionResult`; Stop outcomes and adapter behaviour are listed separately in section 5.2. In the Quote column, `default` means `quote: '"'` and `quoteObserved: false`; non-default means `quoteObserved: true`. In the Escape column, `default` means `escape: 'double'` and `escapeObserved: false`; non-default means `escapeObserved: true`. The 15 cue codes in section 3.6 are exhaustive: a code not listed in a row must not fire for that vector. Cue codes are listed in canonical order.

### 5.1 Successful detection results (D01–D22)

| ID | Input (JSON string literal) | Delimiter | Quote | Escape | BOM | lineEnding | header | confidence / band / ambiguous | Cue codes | Candidates `(delimiter, score, m, k/n)` |
|---|---|---|---|---|---|---|---|---|---|---|
| D01 | `"id,name,amount\n1,Alice,12.50\n2,Bob,7.00\n3,Cara,19.99"` | `,` | `"` default | `double` default | false | `lf` | `present` | `0.99` / `high` / false | `quote_not_observed`, `escape_not_observed` | `(,, 1, 3, 4/4)` |
| D02 | `"produk;harga;stok\nroti;1,5;10\nteh;2,75;20\nkopi;3,5;5"` | `;` | `"` default | `double` default | false | `lf` | `present` | `0.99` / `high` / false | `decimal_comma_suspected`, `quote_not_observed`, `escape_not_observed` | `(;, 1, 3, 4/4)`, `(,, 0.75, 2, 3/4)` |
| D03 | `"order\tcustomer\tqty\nA-100\tAcme Corp\t4\nA-101\tGlobex\t12"` | `\t` | `"` default | `double` default | false | `lf` | `present` | `0.99` / `high` / false | `quote_not_observed`, `escape_not_observed` | `(\t, 1, 3, 3/3)` |
| D04 | `"code\u007Clabel\u007Cprice\r\nP1\u007CBolt\u007C0.50\r\nP2\u007CNut\u007C0.10\r\nP3\u007CWasher\u007C0.05"` | `\|` | `"` default | `double` default | false | `crlf` | `present` | `0.99` / `high` / false | `quote_not_observed`, `escape_not_observed` | `(\|, 1, 3, 4/4)` |
| D05 | `"\uFEFFid,name\n1,Alice\n2,Bob"` | `,` | `"` default | `double` default | true | `lf` | `present` | `0.99` / `high` / false | `bom_detected`, `quote_not_observed`, `escape_not_observed` | `(,, 1, 2, 3/3)` |
| D06 | `"id,note\r\n1,\"line one\nline two\"\r\n2,plain\r\n"` | `,` | `"` | `double` default | false | `crlf` | `present` | `0.99` / `high` / false | `escape_not_observed` | `(,, 1, 2, 3/3)` |
| D07 | `"name,quote\nAlice,\"She said \"\"hi\"\", today\"\nBob,\"plain\"\nCara,\"a \"\"b\"\" c\""` | `,` | `"` | `double` | false | `lf` | `uncertain` | `0.99` / `high` / false | `header_uncertain` | `(,, 1, 2, 4/4)` |
| D08 | `"name\nAlice\nBob\nCara"` | `,` (default) | `"` default | `double` default | false | `lf` | `uncertain` | `0` / `low` / true | `no_delimiter_evidence`, `quote_not_observed`, `escape_not_observed`, `header_uncertain` | none (`candidates: []`) |
| D09 | `"a,b;c\nd,e;f\ng,h;i"` | `,` | `"` default | `double` default | false | `lf` | `uncertain` | `0` / `low` / true | `ambiguous_delimiter`, `quote_not_observed`, `escape_not_observed`, `header_uncertain` | `(,, 1, 2, 3/3)`, `(;, 1, 2, 3/3)` |
| D10 | `"id,name,amount\n1,Alice,10\n2,Bob,20\n\n3,Cara\n4,Dan,40\n5,Eve,50\n6,Frank,60"` | `,` | `"` default | `double` default | false | `lf` | `present` | `0.857` / `high` / false | `inconsistent_field_counts`, `blank_rows_ignored`, `quote_not_observed`, `escape_not_observed` | `(,, 0.857, 3, 6/7)` |
| D11 | `"a,b,c"` | `,` | `"` default | `double` default | false | `none` | `uncertain` | `0.5` / `low` / true | `single_record`, `quote_not_observed`, `escape_not_observed`, `no_line_ending`, `header_uncertain` | `(,, 1, 3, 1/1)` |
| D12 | `"a,b\n1,2"` | `,` | `"` default | `double` default | false | `lf` | `present` | `0.99` / `high` / false | `quote_not_observed`, `escape_not_observed` | `(,, 1, 2, 2/2)` |
| D13 | `"id,note\n1,\"hello, world\n2,ok"` | `,` | `"` | `double` default | false | `lf` | `uncertain` | `0.35` / `low` / true | `single_record`, `unclosed_quote`, `escape_not_observed`, `header_uncertain` | `(,, 1, 2, 1/1)` |
| D14 | `"id,note\n1,\"abc\"def\n2,ok\n3,fine"` | `,` | `"` | `double` default | false | `lf` | `present` | `0.35` / `low` / true | `invalid_closing_quote`, `escape_not_observed` | `(,, 1, 2, 4/4)` |
| D15 | `"id,quote\n1,\"She said \\\"hi\\\"\"\n2,\"plain\"\n3,\"a \\\"b\\\" c\""` | `,` | `"` | `backslash` | false | `lf` | `present` | `0.99` / `high` / false | none (`cues: []`) | `(,, 1, 2, 4/4)` |
| D16 | `"id,name\r\n1,Alice\n2,Bob\r\n3,Cara"` | `,` | `"` default | `double` default | false | `mixed` | `present` | `0.99` / `high` / false | `quote_not_observed`, `escape_not_observed`, `mixed_line_endings` | `(,, 1, 2, 4/4)` |
| D17 | `"a,b\r1,2\r3,4"` | `,` | `"` default | `double` default | false | `cr` | `present` | `0.99` / `high` / false | `quote_not_observed`, `escape_not_observed` | `(,, 1, 2, 3/3)` |
| D18 | `"name;note\nAlice;'a;b'\nBob;'c;d'\nCara;'e;f'"` | `;` | `'` | `double` default | false | `lf` | `uncertain` | `0.99` / `high` / false | `escape_not_observed`, `header_uncertain` | `(;, 1, 2, 4/4)` |
| D19 | `"1,2\n3,4\n5,6"` | `,` | `"` default | `double` default | false | `lf` | `absent` | `0.99` / `high` / false | `quote_not_observed`, `escape_not_observed` | `(,, 1, 2, 3/3)` |
| D20 | `"id,note\n1,'it''s, fine'\n2,'ok'\n3,'yes'"` | `,` | `'` | `double` | false | `lf` | `present` | `0.99` / `high` / false | none (`cues: []`) | `(,, 1, 2, 4/4)` |
| D21 | `"1,23;4,56\n7,89;1,01"` | `;` | `"` default | `double` default | false | `lf` | `absent` | `0` / `low` / true | `ambiguous_delimiter`, `decimal_comma_suspected`, `quote_not_observed`, `escape_not_observed` | `(;, 1, 2, 2/2)`, `(,, 1, 3, 2/2)` |
| D22 | `"\"Doe, John\"\n\"Smith, Jane\"\n\"Lee, Ann\""` | `,` (default) | `"` | `double` default | false | `lf` | `uncertain` | `0` / `low` / true | `no_delimiter_evidence`, `escape_not_observed`, `header_uncertain` | none (`candidates: []`) |

Additional exact diagnostics assertions for key vectors:

- D01: candidates length 1; all other delimiters have fit 0 and are absent. `headerSignals`: `headerLikeColumns: 2`, `dataLikeColumns: 0`, `neutralColumns: 1`, `comparedRows: 3`. Raw 1 capped to `confidence: 0.99`, `high`, `ambiguous: false`.
- D02: winner semicolon; comma candidate remains listed with score `0.75`, `modalFieldCount: 2`, `matchingRecords: 3`, `records: 4`. `commaExplainedByDecimals` is true, comma effective competitor fit is 0, gap 1, raw 1 capped to `confidence: 0.99`, `high`, `ambiguous: false`; `decimal_comma_suspected` fires. `headerSignals`: headerLike 2 (`harga`, `stok`), neutral 1 (`produk`), dataLike 0, comparedRows 3.
- D06: `records: 3`, `modalFieldCount: 2`; lineEnding `crlf` even though LF occurs inside the quoted field; `quoteObserved: true`; `escapeObserved: false`.
- D07: comma inside `"She said ""hi"", today"` does not split the field; double config wins cleanly with fit 1 over backslash config fit `0.75`; `escapeObserved: true`, `quoteObserved: true`, `dialect.header: 'uncertain'` because both columns are all-text; `headerSignals`: headerLike 0, dataLike 0, neutral 2, comparedRows 3; confidence `0.99`, `ambiguous: false` (dialect clear, header uncertain).
- D08: `records: 4`, `consistentRecords: 4`, `irregularRecords: 0`, `modalFieldCount: 1`, `blankRecordsIgnored: 0`, `candidates: []`; fallback delimiter `,`, escape `double`, `dialect.header: 'uncertain'`; `confidence: 0`, `ambiguous: true`; `headerSignals`: all 0 except neutral 1 (headerLike 0, dataLike 0, neutral 1, comparedRows 3).
- D09: candidates comma then semicolon, both score 1, modal 2, matching 3, records 3; comma chosen by priority (no decimal-comma tie preference applies); gap 0, raw 0, `confidence: 0`, `ambiguous: true`; `ambiguous_delimiter` fires, consistent with `ambiguous: true`.
- D10: `records: 7`, `consistentRecords: 6`, `irregularRecords: 1`, `modalFieldCount: 3`, `blankRecordsIgnored: 1`; fitW `6/7`, fitS 0, gap `6/7 >= 1/4`; raw `(6/7) * 1 * 1 = 6/7 = 0.857142...`, round3 `0.857`; cap `0.99` not reached; `confidence: 0.857`, `high`, `ambiguous: false` (n=7, k=6, clear margin); headerSignals headerLike 2, neutral 1, dataLike 0, comparedRows 5; cue `inconsistent_field_counts` still fires.
- D11: `records: 1`, `consistentRecords: 1`, `modalFieldCount: 3`, `blankRecordsIgnored: 0`; support `1/2`; raw `1 * 1 * 0.5 = 0.5`; `confidence: 0.5`, `low`, `ambiguous: true`; `dialect.header: 'uncertain'`, `headerSignals` all 0, comparedRows 0; `ambiguous_delimiter` does not fire because there is only one candidate.
- D12: `records: 2`, `consistentRecords: 2`, `modalFieldCount: 2`; support 1; gap 1; raw 1 capped to `confidence: 0.99`, `high`, `ambiguous: false`; `dialect.header: 'present'`, headerSignals headerLike 2, comparedRows 1.
- D13: trailing incomplete record discarded, so `records: 1`, `consistentRecords: 1`, `modalFieldCount: 2`, `unclosedQuote: true`, `invalidClosingQuote: false`, `quoteObserved: true`, `escapeObserved: false`, lineEnding `lf`; raw `0.5`, cap `0.35`, confidence `0.35`, `low`, `ambiguous: true`; `dialect.header: 'uncertain'`.
- D14: `records: 4`, `consistentRecords: 4`, `irregularRecords: 0`, `invalidClosingQuote: true`, `unclosedQuote: false`, `quoteObserved: true`, `escapeObserved: false`; raw 1, cap `0.35`, confidence `0.35`, `low`, `ambiguous: true`; `dialect.header: 'present'`.
- D15: double config reports invalid closing text while backslash config is clean with fit 1; backslash wins; `escapeObserved: true`, `unclosedQuote: false`, `invalidClosingQuote: false`, `dialect.header: 'present'`, `cues: []`, confidence `0.99`, `high`, `ambiguous: false`.
- D16: lineEnding `mixed` (terminator kinds CRLF and LF); records 4; confidence `0.99`, `high`, `ambiguous: false`.
- D18: `quote: "'"`, `quoteObserved: true`, `mixedQuoteChars: false`, `escapeObserved: false`, `dialect.header: 'uncertain'`; both quoted semicolons are field content; headerSignals neutral 2, comparedRows 3. Adapter `escape`/`escapeChar` is `'` (active quote), because default `double` style still uses the active quote for escaping. D18 parses cleanly in both pinned parsers in the real-parser suite (section 4.3).
- D20: `quote: "'"`, `escape: 'double'`, `escapeObserved: true`, `mixedQuoteChars: false`, `dialect.header: 'present'` (id column typed contrast, `id` and `note` non-empty distinct); confidence `0.99`, `high`, `ambiguous: false`; `cues: []`. Adapter `escape`/`escapeChar` is `'` (active quote); D20 parses cleanly in both pinned parsers in the real-parser suite (section 4.3).
- D21: comma config has fit `2/2` with modal width 3; semicolon config has fit `2/2` with modal width 2; `commaExplainedByDecimals` true. Without the display tie preference, comma would display first by priority; the preference instead selects clean semicolon. Both candidates remain, semicolon first and comma second. The tie is not discounted for confidence (`fitComma === fitW`), so `fitS = 1`, gap 0, raw 0, confidence 0, `low`, `ambiguous: true`; comma is never high. Winner diagnostics: `records: 2`, `consistentRecords: 2`, `irregularRecords: 0`, `modalFieldCount: 2`. `dialect.header: 'absent'` because both rows are typed numbers (dataLike 2, headerLike 0, neutral 0, comparedRows 1).
- D22: all four delimiter configs have `modalFieldCount: 1`, so fit 0 and `candidates: []`; fallback delimiter `,`; `records: 3`, `consistentRecords: 3`, `irregularRecords: 0`, `modalFieldCount: 1`, `blankRecordsIgnored: 0`, `quoteObserved: true`, `quote: '"'`, `escapeObserved: false`, lineEnding `lf`; commas inside quoted fields are content, never delimiter evidence. `headerSignals`: headerLike 0, dataLike 0, neutral 1, comparedRows 2, so `dialect.header: 'uncertain'`; `confidence: 0`, `low`, `ambiguous: true`; cues include `no_delimiter_evidence` and do not include `quote_not_observed` or `single_record`.

### 5.2 Stop outcomes and adapters

| ID | Call | Expected |
|---|---|---|
| E01 | `detectDialect(123)`, and also `null`, `undefined`, `["a,b"]`, `{}`, `new String("a,b")` | Throws `CsvDialectError`: `name === 'CsvDialectError'`, `instanceof CsvDialectError === true`, `code === 'ERR_INVALID_INPUT'`, `message` is a non-empty string. No result object is returned. No logging |
| E02 | `detectDialect("")` | Throws `CsvDialectError` with `code === 'ERR_EMPTY_INPUT'` |
| E03 | `detectDialect("   \n\t\r\n")` | Throws `CsvDialectError` with `code === 'ERR_EMPTY_INPUT'` |
| E04 | `detectDialect("\uFEFF")`, `detectDialect("\uFEFF \n\t")` | Throws `CsvDialectError` with `code === 'ERR_EMPTY_INPUT'` (removing one leading BOM leaves zero non-whitespace characters) |
| E05 | `detectDialect("a")`, `detectDialect(" a \n")`, `detectDialect("\uFEFFa")` | Throws `CsvDialectError` with `code === 'ERR_TOO_SHORT'` (exactly one non-whitespace character after removing the leading BOM). No result object is returned |
| E06 | `detectDialect("ab")` | Not an error: two non-whitespace characters pass the gate. Result: delimiter `,` fallback, quote `"` default, escape `double` default, `bom: false`, `lineEnding: 'none'`, `dialect.header: 'uncertain'`, confidence `0`, `low`, `ambiguous: true`; cues in order `no_delimiter_evidence`, `single_record`, `quote_not_observed`, `escape_not_observed`, `no_line_ending`, `header_uncertain`; `candidates: []`; diagnostics `records: 1`, `consistentRecords: 1`, `irregularRecords: 0`, `modalFieldCount: 1`, `blankRecordsIgnored: 0`, `quoteObserved: false`, `escapeObserved: false`, headerSignals all 0 |
| E07 | Either adapter called with any `DetectionResult` from section 5.1, including D09, D13, D21, and D22 | Returns the section 4 option object for that result and does not mutate the detection result. Adapters never throw `CsvDialectError` for a detection result |
| E08 | Either adapter called with a non-result or malformed argument: `null`, `undefined`, `{}`, `{ dialect: null }`, or a dialect with an out-of-domain field such as `header: 'maybe'`, `delimiter: ':'`, `escape: 'none'`, or `bom: 'yes'` | Throws `TypeError` (not `CsvDialectError`), with a non-empty message, before returning an object; does not mutate the argument. This guard is separate from `detectDialect` input errors |

Tests must assert the thrown error's `code`, `name`, and `instanceof` for `CsvDialectError` Stop cases, `TypeError` for E08, the result shape, `dialect.header`, `confidence`, `band`, `ambiguous`, and cue `code`/`severity` for returned cases, and never assert exact error or cue message text. A different thrown message is not a failure if the class and stable fields or `code` are right.

### 5.3 Adapter expectations for selected vectors

In the table, `'\\'` is the JavaScript literal for a one-character backslash string. For doubled style, `escape` / `escapeChar` equals the active `quote` / `quoteChar`: `"` for double-quote dialects and `'` for single-quote dialects (D18 and D20 both use `'`); backslash style always emits one backslash. Every csv-parse object has exactly the keys shown; every Papa object has exactly the keys shown (absent optional keys mean no key at all).

| Vector | `toCsvParseOptions` result | `toPapaparseConfig` result |
|---|---|---|
| D01 | `{ bom: false, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\n', columns: true }` | `{ delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '"', header: true }` |
| D02 | `{ bom: false, delimiter: ';', quote: '"', escape: '"', record_delimiter: '\n', columns: true }` | `{ delimiter: ';', newline: '\n', quoteChar: '"', escapeChar: '"', header: true }` |
| D05 | `{ bom: true, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\n', columns: true }` | `{ delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '"', header: true }` (no `bom` key exists in Papa config) |
| D06 | `{ bom: false, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\r\n', columns: true }` | `{ delimiter: ',', newline: '\r\n', quoteChar: '"', escapeChar: '"', header: true }` |
| D07 | `{ bom: false, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\n', columns: false }` | `{ delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '"', header: false }` |
| D10 | `{ bom: false, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\n', columns: true }` | `{ delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '"', header: true }` |
| D11 | `{ bom: false, delimiter: ',', quote: '"', escape: '"', columns: false }` (no `record_delimiter` key) | `{ delimiter: ',', quoteChar: '"', escapeChar: '"', header: false }` (no `newline` key) |
| D13 | `{ bom: false, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\n', columns: false }` | `{ delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '"', header: false }` |
| D15 | `{ bom: false, delimiter: ',', quote: '"', escape: '\\', record_delimiter: '\n', columns: true }` | `{ delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '\\', header: true }` |
| D16 | `{ bom: false, delimiter: ',', quote: '"', escape: '"', columns: true }` (no `record_delimiter` key) | `{ delimiter: ',', quoteChar: '"', escapeChar: '"', header: true }` (no `newline` key) |
| D18 | `{ bom: false, delimiter: ';', quote: "'", escape: "'", record_delimiter: '\n', columns: false }` | `{ delimiter: ';', newline: '\n', quoteChar: "'", escapeChar: "'", header: false }` |
| D20 | `{ bom: false, delimiter: ',', quote: "'", escape: "'", record_delimiter: '\n', columns: true }` | `{ delimiter: ',', newline: '\n', quoteChar: "'", escapeChar: "'", header: true }` |
| D21 | `{ bom: false, delimiter: ';', quote: '"', escape: '"', record_delimiter: '\n', columns: false }` | `{ delimiter: ';', newline: '\n', quoteChar: '"', escapeChar: '"', header: false }` |
| D22 | `{ bom: false, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\n', columns: false }` | `{ delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '"', header: false }` |

## 6. Not claimed, not tested

- No accuracy percentage, benchmark, or real-world reliability claim until backed by committed fixtures, tests, and fixture regression counts only.
- Not a CSV parser, validator, repair tool, schema/type inference engine, CLI, or encoding detector. Input is a decoded string only.
- Adapter option key sets follow the mapping in sections 4.1 and 4.2, including the active-quote doubled-style value (`dialect.quote`). Runtime compatibility claims are limited to pinned parsers and vectors actually tested: the real-parser suite parses D18 and D20 cleanly with `csv-parse@7.0.3` and `papaparse@5.7.2`, and the full suite reports 96 passed and 0 failed. No general accuracy or compatibility claim is made, and ragged or malformed fixtures are never rescued by adapter options.

## 7. Runtime and TypeScript support

Bun and TypeScript are supported alongside Node.js. The decision, package scripts, consumer checks, and documentation requirements are in [ADR 0002](adr/0002-runtime-and-typescript-support.md). This section summarizes the runtime and packaging guarantees; it adds no public API, detector behavior, fixture, parser-compatibility, or version change.

- **Runtime matrix:** Node.js `>=20` and Bun `>=1.4.5` are the declared baselines. README records the exact tested versions (Node `v26.15.1`, npm `11.21.3`, Bun `1.5.0`, and pinned TypeScript `5.9.3`) and makes no untested-runtime claim. The package stays ESM-only with no CJS build or `require` condition and no browser, Deno, or edge-runtime claim.
- **Package shape:** version `0.1.1`, `"type": "module"`, `"license": "MIT"` with a standard root `LICENSE` file, `"files": ["dist"]`, `"sideEffects": false`, zero runtime dependencies, public npm publishing (`publishConfig.access: "public"`), and repository/homepage/bugs links to `afrizaldm/csv-dialect` on GitHub. The existing `exports["."]` (`types` to `./dist/index.d.ts`, `import` to `./dist/index.js`) and top-level `types` stay intact. `engines` declares `node: >=20` and `bun: >=1.4.5`. Shipped runtime code uses only standard ECMAScript and relative imports; public declarations reference no Node or Bun ambient types, so consumers need no extra type package.
- **TypeScript support:** declarations are generated by the existing build as `dist/*.d.ts` and exposed through `exports["."].types` and top-level `types`. Consumers import named ESM exports from the public package specifier `csv-dialect`, never from `src/` or internal `dist/*` paths. Consumer typechecks use pinned TypeScript `5.9.3` with strict settings, no `any` or suppression workarounds, and `types: []` under both `NodeNext` (`module: NodeNext`, `moduleResolution: NodeNext`) and `Bundler` (`module: ESNext`, `moduleResolution: Bundler`) resolution. The consumer also runs with Bun and exits 0 against the built package.
- **Scripts:** `test:bun` builds then runs `bun test` over the same six test files, reporting 96 passed and 0 failed including the real-parser tests and containing the line `committed fixture suite: 20/20 matched expected dialect/flags`. `demo:bun` builds then runs `bun demo/quickstart.mjs`, exiting 0 with output identical to the Node demo and README block. `test:types` builds then runs both `tsc` consumer configurations and the Bun TypeScript consumer. Each script works via `npm run <name>` or `bun run <name>` after `npm ci`; Node `npm test` reports 96 passed and 0 failed. `prepack` runs `npm run build`, and `prepublishOnly` runs `npm run typecheck && npm test`.
- **README and limits:** README includes a `Runtime and TypeScript support` section with the verified version matrix, commands, TypeScript usage example, ADR 0002 link, and explicit limits (ESM only, Bun tested on the recorded version, no general parser-compatibility or accuracy percentage claim). Fixture files are exactly 20.
