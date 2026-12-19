import type {
  CsvParseOptions,
  Delimiter,
  DetectionResult,
  EscapeStyle,
  LineEnding,
  PapaparseConfig,
  QuoteChar,
} from './types.js';

const DELIMITERS: readonly Delimiter[] = [',', ';', '\t', '|'];
const QUOTES: readonly QuoteChar[] = ['"', "'"];
const ESCAPES: readonly EscapeStyle[] = ['double', 'backslash'];
const LINE_ENDINGS: readonly LineEnding[] = ['crlf', 'lf', 'cr', 'mixed', 'none'];
const HEADERS: readonly string[] = ['present', 'absent', 'uncertain'];

function isAllowed<T extends string>(allowed: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

function assertDetectionResult(value: unknown, adapterName: string): asserts value is DetectionResult {
  const fail = (detail: string): never => {
    throw new TypeError(`${adapterName} expected a detection result with a valid dialect (${detail}).`);
  };
  if (typeof value !== 'object' || value === null) {
    fail('the argument must be an object');
  }
  const dialect = (value as { dialect?: unknown }).dialect;
  if (typeof dialect !== 'object' || dialect === null) {
    fail('dialect must be an object');
  }
  const d = dialect as Record<string, unknown>;
  if (!isAllowed(DELIMITERS, d.delimiter)) fail('delimiter is not supported');
  if (!isAllowed(QUOTES, d.quote)) fail('quote is not supported');
  if (!isAllowed(ESCAPES, d.escape)) fail('escape is not supported');
  if (typeof d.bom !== 'boolean') fail('bom must be a boolean');
  if (!isAllowed(LINE_ENDINGS, d.lineEnding)) fail('lineEnding is not supported');
  if (!isAllowed(HEADERS, d.header)) fail('header must be present, absent, or uncertain');
}

function resolveRecordDelimiter(lineEnding: LineEnding): '\r\n' | '\n' | '\r' | undefined {
  if (lineEnding === 'crlf') return '\r\n';
  if (lineEnding === 'lf') return '\n';
  if (lineEnding === 'cr') return '\r';
  return undefined;
}

/**
 * Translate a detection result into options for `csv-parse`.
 *
 * The adapter reads only `detection.dialect`, returns a fresh plain object,
 * never mutates the result, and emits only `bom`, `delimiter`, `quote`,
 * `escape`, optional `record_delimiter`, and `columns`. `escape` is the active
 * quote character (`dialect.quote`) for doubled-quote style, and one
 * backslash character for backslash style. `record_delimiter` is omitted
 * (absent, not `undefined`) when the line ending is `mixed` or `none` so the
 * parser can auto-detect it. `columns` is `true` only when
 * `dialect.header === 'present'`; `'absent'` and `'uncertain'` both map to
 * `false`, so callers that need certainty must inspect `dialect.header`.
 *
 * @param detection A result returned by `detectDialect`.
 * @returns Fresh `csv-parse` options object with syntax keys only.
 * @throws {TypeError} When `detection` is not an object with a valid `dialect` shape.
 */
export function toCsvParseOptions(detection: DetectionResult): CsvParseOptions {
  assertDetectionResult(detection, 'toCsvParseOptions');
  const d = detection.dialect;
  const escape: QuoteChar | '\\' = d.escape === 'backslash' ? '\\' : d.quote;
  const columns = d.header === 'present';
  const recordDelimiter = resolveRecordDelimiter(d.lineEnding);
  if (recordDelimiter !== undefined) {
    return {
      bom: d.bom,
      delimiter: d.delimiter,
      quote: d.quote,
      escape,
      record_delimiter: recordDelimiter,
      columns,
    };
  }
  return {
    bom: d.bom,
    delimiter: d.delimiter,
    quote: d.quote,
    escape,
    columns,
  };
}

/**
 * Translate a detection result into a configuration object for Papa Parse.
 *
 * The adapter reads only `detection.dialect`, returns a fresh plain object,
 * never mutates the result, and emits only `delimiter`, optional `newline`,
 * `quoteChar`, `escapeChar`, and `header`. `escapeChar` is the active quote
 * character (`dialect.quote`) for doubled-quote style, and one backslash
 * character for backslash style. `newline` is omitted (absent, not `undefined`)
 * when the line ending is `mixed` or `none` so the parser can auto-detect it.
 * There is never a `bom` key: Papa Parse strips a leading BOM itself. `header`
 * is `true` only when `dialect.header === 'present'`; `'absent'` and
 * `'uncertain'` both map to `false`, so callers that need certainty must
 * inspect `dialect.header`.
 *
 * @param detection A result returned by `detectDialect`.
 * @returns Fresh Papa Parse configuration object with syntax keys only.
 * @throws {TypeError} When `detection` is not an object with a valid `dialect` shape.
 */
export function toPapaparseConfig(detection: DetectionResult): PapaparseConfig {
  assertDetectionResult(detection, 'toPapaparseConfig');
  const d = detection.dialect;
  const escapeChar: QuoteChar | '\\' = d.escape === 'backslash' ? '\\' : d.quote;
  const header = d.header === 'present';
  const newline = resolveRecordDelimiter(d.lineEnding);
  if (newline !== undefined) {
    return {
      delimiter: d.delimiter,
      newline,
      quoteChar: d.quote,
      escapeChar,
      header,
    };
  }
  return {
    delimiter: d.delimiter,
    quoteChar: d.quote,
    escapeChar,
    header,
  };
}
