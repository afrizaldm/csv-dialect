/**
 * Delimiter characters supported by csv-dialect.
 * Listed in tie-break priority order: comma, semicolon, tab, pipe.
 */
export type Delimiter = ',' | ';' | '\t' | '|';

/** Quote character reported as the effective parser setting. */
export type QuoteChar = '"' | "'";

/** Escape style reported as the effective parser setting. */
export type EscapeStyle = 'double' | 'backslash';

/** Line-ending style observed in record terminators outside quoted fields. */
export type LineEnding = 'crlf' | 'lf' | 'cr' | 'mixed' | 'none';

/**
 * Tri-state header heuristic result, independent of dialect confidence.
 * - `present`: the first record looks like a header over typed data.
 * - `absent`: the first record already looks like typed data.
 * - `uncertain`: not enough or conflicting evidence; adapters map this to `false`.
 */
export type HeaderState = 'present' | 'absent' | 'uncertain';

/** Confidence band computed from the rounded confidence score. */
export type ConfidenceBand = 'low' | 'medium' | 'high';

/** One delimiter candidate with its modal-width consistency score. */
export interface Candidate {
  /** Delimiter for this candidate. */
  delimiter: Delimiter;
  /** Raw modal-width consistency `k / n`, rounded to 3 decimals. */
  score: number;
  /** Most frequent field count in complete non-blank records (at least 2). */
  modalFieldCount: number;
  /** Number of records whose field count equals `modalFieldCount`. */
  matchingRecords: number;
  /** Number of complete non-blank records inspected. */
  records: number;
}

/** Stable machine-readable cue codes, always ordered canonically in `cues`. */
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

/** One explanatory cue attached to a detection result. */
export interface Cue {
  /** Stable cue identifier. */
  code: CueCode;
  /** `info` for observations, `warning` for conditions worth checking. */
  severity: 'info' | 'warning';
  /** Plain English explanation; not a stable contract. */
  message: string;
}

/** Parse facts from the displayed winning configuration. */
export interface Diagnostics {
  /** Complete non-blank records inspected. */
  records: number;
  /** Records whose field count equals `modalFieldCount`. */
  consistentRecords: number;
  /** `records - consistentRecords`. */
  irregularRecords: number;
  /** Most frequent field count, or `0` when there are no complete records. */
  modalFieldCount: number;
  /** Zero-character records skipped between terminators. */
  blankRecordsIgnored: number;
  /** At least one quoted field was opened in the winning parse. */
  quoteObserved: boolean;
  /** The winning escape style was actually observed. */
  escapeObserved: boolean;
  /** Both single and double quotes opened quoted fields. */
  mixedQuoteChars: boolean;
  /** End of input occurred inside an open quoted field. */
  unclosedQuote: boolean;
  /** Text followed a closing quote before a delimiter or record terminator. */
  invalidClosingQuote: boolean;
  /** Column signals used by the header heuristic. */
  headerSignals: {
    /** Columns where the first cell looks like a text label over typed data. */
    headerLikeColumns: number;
    /** Columns where the first cell is typed and data cells are typed. */
    dataLikeColumns: number;
    /** Columns with no clear signal. */
    neutralColumns: number;
    /** Complete non-blank records after the first that share its field count. */
    comparedRows: number;
  };
}

/** Effective parser syntax facts detected from a CSV sample. */
export interface Dialect {
  /** Winning delimiter, or `,` when no delimiter has evidence. */
  delimiter: Delimiter;
  /** Observed quote character, defaulting to `"` when quoting was not seen. */
  quote: QuoteChar;
  /** Winning escape style, defaulting to `double`. */
  escape: EscapeStyle;
  /** True only when the sample started with U+FEFF, which is stripped for analysis. */
  bom: boolean;
  /** Dominant line-ending style outside quoted fields. */
  lineEnding: LineEnding;
  /** Tri-state header heuristic result; never affects confidence. */
  header: HeaderState;
}

/** Result returned by `detectDialect`. */
export interface DetectionResult {
  /** Detected syntax facts ready for the adapters. */
  dialect: Dialect;
  /** Heuristic score in `0..0.99`, rounded to 3 decimals; never `1.0`. */
  confidence: number;
  /** Band computed from the rounded confidence. */
  band: ConfidenceBand;
  /** Invariant: `ambiguous === (confidence <= 0.50) === (band === 'low')`. */
  ambiguous: boolean;
  /** Delimiter candidates with fit above zero, displayed winner first. */
  candidates: Candidate[];
  /** Cue entries in canonical order. */
  cues: Cue[];
  /** Parse facts from the displayed winning configuration. */
  diagnostics: Diagnostics;
}

/** Options for `csv-parse` returned by `toCsvParseOptions`. */
export interface CsvParseOptions {
  /** True when the sample started with a UTF-8 BOM. */
  bom: boolean;
  /** Field delimiter. */
  delimiter: Delimiter;
  /** Quote character. */
  quote: QuoteChar;
  /** Escape character: the active quote for doubled quotes, `\` for backslash escaping. */
  escape: QuoteChar | '\\';
  /** Record delimiter; absent for `mixed` or `none` so the parser auto-detects. */
  record_delimiter?: '\r\n' | '\n' | '\r';
  /** True only when `dialect.header === 'present'`; uncertain maps to `false`. */
  columns: boolean;
}

/** Options for Papa Parse returned by `toPapaparseConfig`. */
export interface PapaparseConfig {
  /** Field delimiter. */
  delimiter: Delimiter;
  /** Record newline; absent for `mixed` or `none` so the parser auto-detects. */
  newline?: '\r\n' | '\n' | '\r';
  /** Quote character. */
  quoteChar: QuoteChar;
  /** Escape character: the active quote for doubled quotes, `\` for backslash escaping. */
  escapeChar: QuoteChar | '\\';
  /** True only when `dialect.header === 'present'`; uncertain maps to `false`. */
  header: boolean;
}
