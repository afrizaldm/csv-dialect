import { CsvDialectError } from './error.js';
import type {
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
} from './types.js';

const DELIMITERS: readonly Delimiter[] = [',', ';', '\t', '|'];
const MARGIN = 0.25;
const MAX_CONFIDENCE = 0.99;
const LOW_CAP = 0.5;
const QUOTE_DAMAGE_CAP = 0.35;
const MIXED_QUOTE_CAP = 0.5;

const DECIMAL_COMMA_FIELD = /^[+-]?\d+,\d+$/;
const NUMBER_RE = /^[+-]?\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const BOOLEAN_RE = /^(?:true|false)$/i;
const LETTER_RE = /\p{L}/u;
const GATE_WHITESPACE_RE = /\s/;

type TermKind = 'crlf' | 'lf' | 'cr';

interface CompleteRecord {
  fields: string[];
  allDelimsDigits: boolean;
}

interface ConfigParse {
  delimiter: Delimiter;
  escape: EscapeStyle;
  records: CompleteRecord[];
  blankRecordsIgnored: number;
  termCrlf: number;
  termLf: number;
  termCr: number;
  openDouble: number;
  openSingle: number;
  doubledEvidence: boolean;
  backslashEvidence: boolean;
  unclosedQuote: boolean;
  invalidClosingQuote: boolean;
  recordsCount: number;
  modalFieldCount: number;
  matchingRecords: number;
  fitNum: number;
  fitDen: number;
  clean: boolean;
  score: number;
  hasDecimalCommaField: boolean;
  allModalDelimsDigitSurrounded: boolean;
}

interface DelimiterEntry {
  d: Delimiter;
  idx: number;
  config: ConfigParse;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function isAsciiDigitAt(s: string, index: number): boolean {
  if (index < 0 || index >= s.length) return false;
  const code = s.charCodeAt(index);
  return code >= 48 && code <= 57;
}

function parseConfig(s: string, delimiter: Delimiter, escape: EscapeStyle): ConfigParse {
  const length = s.length;
  const records: CompleteRecord[] = [];
  let blankRecordsIgnored = 0;
  let termCrlf = 0;
  let termLf = 0;
  let termCr = 0;
  let openDouble = 0;
  let openSingle = 0;
  let doubledEvidence = false;
  let backslashEvidence = false;
  let unclosedQuote = false;
  let invalidClosingQuote = false;

  const termAt = (pos: number): { kind: TermKind; len: number } | null => {
    if (pos >= length) return null;
    const code = s.charCodeAt(pos);
    if (code === 13) {
      if (pos + 1 < length && s.charCodeAt(pos + 1) === 10) return { kind: 'crlf', len: 2 };
      return { kind: 'cr', len: 1 };
    }
    if (code === 10) return { kind: 'lf', len: 1 };
    return null;
  };

  const tallyTerm = (kind: TermKind): void => {
    if (kind === 'crlf') termCrlf += 1;
    else if (kind === 'lf') termLf += 1;
    else termCr += 1;
  };

  let i = 0;
  outer: while (i < length) {
    const blank = termAt(i);
    if (blank) {
      blankRecordsIgnored += 1;
      tallyTerm(blank.kind);
      i += blank.len;
      continue;
    }

    const fields: string[] = [];
    let allDelimsDigits = true;
    let aborted = false;

    inner: while (true) {
      let field = '';
      if (i < length) {
        const c = s[i];
        if (c === '"' || c === "'") {
          if (c === '"') openDouble += 1;
          else openSingle += 1;
          i += 1;
          let closed = false;

          while (i < length) {
            const ch = s[i];
            if (escape === 'double') {
              if (ch === c) {
                if (i + 1 < length && s[i + 1] === c) {
                  field += c;
                  doubledEvidence = true;
                  i += 2;
                } else {
                  i += 1;
                  closed = true;
                  break;
                }
              } else {
                field += ch;
                i += 1;
              }
            } else {
              if (ch === '\\') {
                if (i + 1 < length && s[i + 1] === c) {
                  field += c;
                  backslashEvidence = true;
                  i += 2;
                } else if (i + 1 < length && s[i + 1] === '\\') {
                  field += '\\';
                  i += 2;
                } else {
                  field += '\\';
                  i += 1;
                }
              } else if (ch === c) {
                i += 1;
                closed = true;
                break;
              } else {
                field += ch;
                i += 1;
              }
            }
          }

          if (!closed) {
            unclosedQuote = true;
            aborted = true;
            break inner;
          }

          if (i < length) {
            const after = termAt(i);
            if (s[i] !== delimiter && !after) {
              invalidClosingQuote = true;
              while (i < length) {
                if (s[i] === delimiter || termAt(i)) break;
                field += s[i];
                i += 1;
              }
            }
          }
        } else {
          while (i < length) {
            if (s[i] === delimiter || termAt(i)) break;
            field += s[i];
            i += 1;
          }
        }
      }

      fields.push(field);

      if (i >= length) break inner;

      const term = termAt(i);
      if (term) {
        tallyTerm(term.kind);
        i += term.len;
        break inner;
      }

      if (!(isAsciiDigitAt(s, i - 1) && isAsciiDigitAt(s, i + 1))) {
        allDelimsDigits = false;
      }
      i += 1;
    }

    if (aborted) {
      // EOF inside an open quoted field: the incomplete trailing record is discarded.
      break outer;
    }
    records.push({ fields, allDelimsDigits });
  }

  const config: ConfigParse = {
    delimiter,
    escape,
    records,
    blankRecordsIgnored,
    termCrlf,
    termLf,
    termCr,
    openDouble,
    openSingle,
    doubledEvidence,
    backslashEvidence,
    unclosedQuote,
    invalidClosingQuote,
    recordsCount: 0,
    modalFieldCount: 0,
    matchingRecords: 0,
    fitNum: 0,
    fitDen: 1,
    clean: true,
    score: 0,
    hasDecimalCommaField: false,
    allModalDelimsDigitSurrounded: false,
  };
  summarizeConfig(config);
  return config;
}

function summarizeConfig(config: ConfigParse): void {
  const n = config.records.length;
  config.recordsCount = n;

  let modalWidth = 0;
  let modalCount = 0;
  if (n > 0) {
    const counts = new Map<number, number>();
    for (const record of config.records) {
      const width = record.fields.length;
      counts.set(width, (counts.get(width) ?? 0) + 1);
    }
    for (const [width, count] of counts) {
      if (count > modalCount || (count === modalCount && width > modalWidth)) {
        modalCount = count;
        modalWidth = width;
      }
    }
  }

  config.modalFieldCount = modalWidth;
  config.matchingRecords = modalCount;
  if (modalWidth >= 2 && n > 0) {
    config.fitNum = modalCount;
    config.fitDen = n;
    config.score = round3(modalCount / n);
  } else {
    config.fitNum = 0;
    config.fitDen = 1;
    config.score = 0;
  }
  config.clean = !config.unclosedQuote && !config.invalidClosingQuote;

  let hasDecimalField = false;
  for (const record of config.records) {
    for (const field of record.fields) {
      if (DECIMAL_COMMA_FIELD.test(field)) {
        hasDecimalField = true;
        break;
      }
    }
    if (hasDecimalField) break;
  }
  config.hasDecimalCommaField = hasDecimalField;

  let allDigits = modalWidth >= 2;
  if (allDigits) {
    for (const record of config.records) {
      if (record.fields.length === modalWidth && !record.allDelimsDigits) {
        allDigits = false;
        break;
      }
    }
  }
  config.allModalDelimsDigitSurrounded = allDigits;
}

function compareRatios(aNum: number, aDen: number, bNum: number, bDen: number): number {
  return aNum * bDen - bNum * aDen;
}

function compareConfigFit(a: ConfigParse, b: ConfigParse): number {
  return compareRatios(a.fitNum, a.fitDen, b.fitNum, b.fitDen);
}

function isPreferredEscape(doubleConfig: ConfigParse, backslashConfig: ConfigParse): boolean {
  const fitCmp = compareConfigFit(doubleConfig, backslashConfig);
  if (fitCmp !== 0) return fitCmp > 0;
  if (doubleConfig.clean !== backslashConfig.clean) return doubleConfig.clean;
  return true;
}

function isTyped(value: string): boolean {
  return NUMBER_RE.test(value) || ISO_DATE_RE.test(value) || BOOLEAN_RE.test(value);
}

function analyzeHeader(records: CompleteRecord[]): { header: HeaderState; signals: Diagnostics['headerSignals'] } {
  const emptySignals: Diagnostics['headerSignals'] = {
    headerLikeColumns: 0,
    dataLikeColumns: 0,
    neutralColumns: 0,
    comparedRows: 0,
  };
  if (records.length < 2) return { header: 'uncertain', signals: emptySignals };

  const first = records[0];
  const firstWidth = first.fields.length;
  const aligned = records.slice(1).filter((record) => record.fields.length === firstWidth);
  if (aligned.length === 0) return { header: 'uncertain', signals: emptySignals };

  let headerLikeColumns = 0;
  let dataLikeColumns = 0;
  let neutralColumns = 0;

  for (let col = 0; col < firstWidth; col += 1) {
    const h = first.fields[col].trim();
    const nonEmpty: string[] = [];
    for (const row of aligned) {
      const cell = row.fields[col].trim();
      if (cell.length > 0) nonEmpty.push(cell);
    }
    if (nonEmpty.length === 0) {
      neutralColumns += 1;
      continue;
    }
    let typedCount = 0;
    for (const cell of nonEmpty) {
      if (isTyped(cell)) typedCount += 1;
    }
    const typedAtLeast60 = 5 * typedCount >= 3 * nonEmpty.length;
    if (h.length > 0 && !isTyped(h) && LETTER_RE.test(h) && typedAtLeast60) {
      headerLikeColumns += 1;
    } else if (isTyped(h) && typedAtLeast60) {
      dataLikeColumns += 1;
    } else {
      neutralColumns += 1;
    }
  }

  const signals: Diagnostics['headerSignals'] = {
    headerLikeColumns,
    dataLikeColumns,
    neutralColumns,
    comparedRows: aligned.length,
  };

  let header: HeaderState;
  if (headerLikeColumns > 0 && dataLikeColumns > 0) {
    header = 'uncertain';
  } else if (dataLikeColumns > 0) {
    header = 'absent';
  } else if (headerLikeColumns > 0) {
    const trimmed = first.fields.map((cell) => cell.trim());
    const allNonEmpty = trimmed.every((cell) => cell.length > 0);
    const allDistinct = new Set(trimmed).size === trimmed.length;
    header = allNonEmpty && allDistinct ? 'present' : 'uncertain';
  } else {
    header = 'uncertain';
  }

  return { header, signals };
}

/**
 * Inspect an already-decoded CSV text sample and return the likely dialect,
 * a heuristic confidence score, cues, diagnostics, and delimiter candidates.
 *
 * The call is synchronous, pure, deterministic, and performs no I/O or logging.
 * Unusable caller input throws `CsvDialectError` with `ERR_INVALID_INPUT`,
 * `ERR_EMPTY_INPUT`, or `ERR_TOO_SHORT`; content problems such as unclosed
 * quotes, ragged rows, or delimiter ties return a normal result with cues.
 *
 * @param input Decoded CSV text sample. At least two non-whitespace characters
 *   are required after removing one leading U+FEFF.
 * @returns Detection result with syntax facts, confidence, cues, and diagnostics.
 * @throws {CsvDialectError} When `input` is not a string, has no non-whitespace
 *   characters, or has only one non-whitespace character.
 */
export function detectDialect(input: string): DetectionResult {
  if (typeof input !== 'string') {
    throw new CsvDialectError('ERR_INVALID_INPUT', 'detectDialect expects a decoded string sample.');
  }

  let content = input;
  let bom = false;
  if (input.charCodeAt(0) === 0xfeff) {
    bom = true;
    content = input.slice(1);
  }

  let nonWhitespaceCount = 0;
  for (const ch of content) {
    const gateWhitespace = ch !== '\uFEFF' && GATE_WHITESPACE_RE.test(ch);
    if (!gateWhitespace) nonWhitespaceCount += 1;
  }
  if (nonWhitespaceCount === 0) {
    throw new CsvDialectError('ERR_EMPTY_INPUT', 'detectDialect received no non-whitespace text to inspect.');
  }
  if (nonWhitespaceCount === 1) {
    throw new CsvDialectError('ERR_TOO_SHORT', 'detectDialect needs at least two non-whitespace characters.');
  }

  const configs = new Map<Delimiter, { double: ConfigParse; backslash: ConfigParse }>();
  for (const delimiter of DELIMITERS) {
    configs.set(delimiter, {
      double: parseConfig(content, delimiter, 'double'),
      backslash: parseConfig(content, delimiter, 'backslash'),
    });
  }

  const entries: DelimiterEntry[] = [];
  const chosenByDelimiter = new Map<Delimiter, ConfigParse>();
  for (let idx = 0; idx < DELIMITERS.length; idx += 1) {
    const d = DELIMITERS[idx];
    const pair = configs.get(d);
    if (!pair) continue;
    const chosen = isPreferredEscape(pair.double, pair.backslash) ? pair.double : pair.backslash;
    chosenByDelimiter.set(d, chosen);
    entries.push({ d, idx, config: chosen });
  }

  const ranked = entries.slice().sort((a, b) => {
    const fitCmp = compareConfigFit(a.config, b.config);
    if (fitCmp !== 0) return fitCmp > 0 ? -1 : 1;
    if (a.config.clean !== b.config.clean) return a.config.clean ? -1 : 1;
    return a.idx - b.idx;
  });

  const noDelimiterEvidence = entries.every((entry) => entry.config.fitNum === 0);
  const commaConfig = chosenByDelimiter.get(',') as ConfigParse;
  const commaExplainedByDecimals =
    commaConfig.modalFieldCount >= 2 && commaConfig.allModalDelimsDigitSurrounded;

  let winnerEntry: DelimiterEntry;
  let fallback = false;
  if (noDelimiterEvidence) {
    fallback = true;
    winnerEntry = { d: ',', idx: 0, config: (configs.get(',') as { double: ConfigParse; backslash: ConfigParse }).double };
  } else {
    winnerEntry = ranked[0];
    if (winnerEntry.d === ',' && commaExplainedByDecimals) {
      const commaFit = winnerEntry.config;
      const preferred = ranked.find(
        (entry) =>
          entry.d !== ',' &&
          entry.config.clean &&
          compareConfigFit(entry.config, commaFit) === 0 &&
          entry.config.hasDecimalCommaField,
      );
      if (preferred) winnerEntry = preferred;
    }
  }
  const winner = winnerEntry.config;

  const candidates: Candidate[] = [];
  if (!fallback) {
    candidates.push({
      delimiter: winnerEntry.d,
      score: winner.score,
      modalFieldCount: winner.modalFieldCount,
      matchingRecords: winner.matchingRecords,
      records: winner.recordsCount,
    });
    const others = entries
      .filter((entry) => entry.d !== winnerEntry.d && entry.config.fitNum > 0)
      .sort((a, b) => {
        const fitCmp = compareConfigFit(a.config, b.config);
        if (fitCmp !== 0) return fitCmp > 0 ? -1 : 1;
        return a.idx - b.idx;
      });
    for (const entry of others) {
      candidates.push({
        delimiter: entry.d,
        score: entry.config.score,
        modalFieldCount: entry.config.modalFieldCount,
        matchingRecords: entry.config.matchingRecords,
        records: entry.config.recordsCount,
      });
    }
  }

  let raw = 0;
  let gapLessThanMargin = false;
  if (candidates.length > 0) {
    const fitWNum = winner.fitNum;
    const fitWDen = winner.fitDen;
    const fitW = fitWNum / fitWDen;

    let discountComma = false;
    if (winnerEntry.d !== ',') {
      const commaEntry = entries.find((entry) => entry.d === ',');
      if (
        commaEntry &&
        commaEntry.config.fitNum > 0 &&
        compareConfigFit(commaEntry.config, winner) < 0 &&
        commaExplainedByDecimals &&
        winner.hasDecimalCommaField
      ) {
        discountComma = true;
      }
    }

    let fitSNum = 0;
    let fitSDen = 1;
    for (const entry of entries) {
      if (entry.d === winnerEntry.d) continue;
      if (entry.config.fitNum === 0) continue;
      if (discountComma && entry.d === ',') continue;
      if (compareRatios(entry.config.fitNum, entry.config.fitDen, fitSNum, fitSDen) > 0) {
        fitSNum = entry.config.fitNum;
        fitSDen = entry.config.fitDen;
      }
    }

    const fitS = fitSNum / fitSDen;
    const diffNum = fitWNum * fitSDen - fitSNum * fitWDen;
    gapLessThanMargin = 4 * diffNum < fitWDen * fitSDen;
    const margin = gapLessThanMargin ? (fitW - fitS) / MARGIN : 1;
    const support = Math.min(1, winner.recordsCount / 2);
    raw = fitW * margin * support;
    if (gapLessThanMargin) raw = Math.min(raw, LOW_CAP);
  }

  const quoteObserved = winner.openDouble + winner.openSingle > 0;
  const mixedQuoteChars = winner.openDouble > 0 && winner.openSingle > 0;
  const quote: QuoteChar = !quoteObserved ? '"' : winner.openSingle > winner.openDouble ? "'" : '"';
  const escapeObserved = winner.escape === 'double' ? winner.doubledEvidence : winner.backslashEvidence;

  let cap = MAX_CONFIDENCE;
  if (winner.unclosedQuote || winner.invalidClosingQuote) cap = Math.min(cap, QUOTE_DAMAGE_CAP);
  if (mixedQuoteChars) cap = Math.min(cap, MIXED_QUOTE_CAP);
  const confidence = round3(Math.min(raw, cap, MAX_CONFIDENCE));
  const band: ConfidenceBand = confidence <= 0.5 ? 'low' : confidence < 0.8 ? 'medium' : 'high';
  const ambiguous = confidence <= 0.5;

  let lineEnding: LineEnding;
  const endingKinds = (winner.termCrlf > 0 ? 1 : 0) + (winner.termLf > 0 ? 1 : 0) + (winner.termCr > 0 ? 1 : 0);
  if (endingKinds === 0) lineEnding = 'none';
  else if (endingKinds > 1) lineEnding = 'mixed';
  else if (winner.termCrlf > 0) lineEnding = 'crlf';
  else if (winner.termLf > 0) lineEnding = 'lf';
  else lineEnding = 'cr';

  const { header, signals: headerSignals } = analyzeHeader(winner.records);
  const recordCount = winner.recordsCount;
  const consistentRecords = winner.matchingRecords;
  const diagnostics: Diagnostics = {
    records: recordCount,
    consistentRecords,
    irregularRecords: recordCount - consistentRecords,
    modalFieldCount: winner.modalFieldCount,
    blankRecordsIgnored: winner.blankRecordsIgnored,
    quoteObserved,
    escapeObserved,
    mixedQuoteChars,
    unclosedQuote: winner.unclosedQuote,
    invalidClosingQuote: winner.invalidClosingQuote,
    headerSignals,
  };

  const cues: Cue[] = [];
  const addCue = (code: CueCode, severity: Cue['severity'], message: string): void => {
    cues.push({ code, severity, message });
  };

  if (bom) {
    addCue('bom_detected', 'info', 'The sample starts with a UTF-8 byte order mark (U+FEFF).');
  }
  if (candidates.length === 0) {
    addCue('no_delimiter_evidence', 'warning', 'No supported delimiter split records into multiple fields outside quotes.');
  }
  if (candidates.length >= 2 && gapLessThanMargin) {
    addCue('ambiguous_delimiter', 'warning', 'Two or more delimiters fit closely, so the delimiter is not reliable.');
  }
  if (winnerEntry.d !== ',' && winner.hasDecimalCommaField) {
    addCue('decimal_comma_suspected', 'info', 'Fields inside the chosen delimiter look like decimal numbers that use commas.');
  }
  if (diagnostics.records === 1) {
    addCue('single_record', 'warning', 'Only one complete record was found, which is not enough to confirm the delimiter.');
  }
  if (diagnostics.irregularRecords > 0) {
    addCue('inconsistent_field_counts', 'warning', 'Some records have a different number of fields than the most common width.');
  }
  if (diagnostics.blankRecordsIgnored > 0) {
    addCue('blank_rows_ignored', 'info', 'Empty lines were skipped while scoring field widths.');
  }
  if (diagnostics.unclosedQuote) {
    addCue('unclosed_quote', 'warning', 'A quoted field was not closed before the end of the sample.');
  }
  if (diagnostics.invalidClosingQuote) {
    addCue('invalid_closing_quote', 'warning', 'Text appeared after a closing quote before the next delimiter or line ending.');
  }
  if (diagnostics.mixedQuoteChars) {
    addCue('mixed_quote_chars', 'warning', 'Both single and double quotes opened fields in the sample.');
  }
  if (!diagnostics.quoteObserved) {
    addCue('quote_not_observed', 'info', 'No quoted field was observed, so the default quote character is reported.');
  }
  if (!diagnostics.escapeObserved) {
    addCue('escape_not_observed', 'info', 'No escaped quote was observed, so the default escape style is reported.');
  }
  if (lineEnding === 'mixed') {
    addCue('mixed_line_endings', 'warning', 'More than one line-ending style appears outside quoted fields.');
  }
  if (lineEnding === 'none') {
    addCue('no_line_ending', 'info', 'No line ending was found outside quoted fields, so the sample looks like a single record.');
  }
  if (header === 'uncertain') {
    addCue('header_uncertain', 'warning', 'The sample does not give clear evidence whether the first record is a header.');
  }

  const dialect: Dialect = {
    delimiter: winnerEntry.d,
    quote,
    escape: winner.escape,
    bom,
    lineEnding,
    header,
  };

  return {
    dialect,
    confidence,
    band,
    ambiguous,
    candidates,
    cues,
    diagnostics,
  };
}
