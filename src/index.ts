/** Structured error thrown by `detectDialect` for unusable caller input. */
export { CsvDialectError } from './error.js';
/** Stable error codes carried by `CsvDialectError.code`. */
export type { CsvDialectErrorCode } from './error.js';
/** Detect the likely CSV dialect of an already-decoded string sample. */
export { detectDialect } from './detector.js';
/**
 * Translate a `DetectionResult` into options for `csv-parse`.
 * Returns a fresh plain object and never mutates the result.
 */
export { toCsvParseOptions } from './adapters.js';
/**
 * Translate a `DetectionResult` into a configuration object for Papa Parse.
 * Returns a fresh plain object and never mutates the result.
 */
export { toPapaparseConfig } from './adapters.js';
/** Public result, dialect, cue, diagnostics, candidate, and adapter types. */
export type {
  Candidate,
  ConfidenceBand,
  Cue,
  CueCode,
  Delimiter,
  DetectionResult,
  Diagnostics,
  Dialect,
  EscapeStyle,
  HeaderState,
  LineEnding,
  QuoteChar,
  CsvParseOptions,
  PapaparseConfig,
} from './types.js';
