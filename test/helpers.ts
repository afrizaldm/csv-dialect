import assert from 'node:assert/strict';
import type { CueCode, DetectionResult } from '../src/index.js';

export const CANONICAL_CUE_ORDER: readonly CueCode[] = [
  'bom_detected',
  'no_delimiter_evidence',
  'ambiguous_delimiter',
  'decimal_comma_suspected',
  'single_record',
  'inconsistent_field_counts',
  'blank_rows_ignored',
  'unclosed_quote',
  'invalid_closing_quote',
  'mixed_quote_chars',
  'quote_not_observed',
  'escape_not_observed',
  'mixed_line_endings',
  'no_line_ending',
  'header_uncertain',
];

export const CUE_SEVERITY: Record<CueCode, 'info' | 'warning'> = {
  bom_detected: 'info',
  no_delimiter_evidence: 'warning',
  ambiguous_delimiter: 'warning',
  decimal_comma_suspected: 'info',
  single_record: 'warning',
  inconsistent_field_counts: 'warning',
  blank_rows_ignored: 'info',
  unclosed_quote: 'warning',
  invalid_closing_quote: 'warning',
  mixed_quote_chars: 'warning',
  quote_not_observed: 'info',
  escape_not_observed: 'info',
  mixed_line_endings: 'warning',
  no_line_ending: 'info',
  header_uncertain: 'warning',
};

export function cueCodes(result: DetectionResult): CueCode[] {
  return result.cues.map((cue) => cue.code);
}

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

/**
 * Contract invariants that must hold for every successful DetectionResult:
 * score bounds, never 1.0, band/ambiguous consistency, cue shape and order,
 * cue firing rules that are directly observable, candidate structure, quote
 * caps, and the high-band evidence rule.
 */
export function assertCommonInvariants(result: DetectionResult): void {
  const codes = cueCodes(result);
  const { dialect, diagnostics, candidates, confidence, band, ambiguous } = result;

  // Confidence range, rounding, and never 1.0.
  assert.equal(typeof confidence, 'number');
  assert.ok(Number.isFinite(confidence));
  assert.ok(confidence >= 0 && confidence <= 0.99, `confidence out of range: ${confidence}`);
  assert.notEqual(confidence, 1);
  assert.equal(round3(confidence), confidence, 'confidence must be rounded to 3 decimals');

  // Band and ambiguous invariants, computed from the rounded confidence.
  const expectedBand = confidence <= 0.5 ? 'low' : confidence < 0.8 ? 'medium' : 'high';
  assert.equal(band, expectedBand);
  assert.equal(ambiguous, confidence <= 0.5);
  assert.equal(ambiguous, band === 'low');

  // Cue shape, canonical order, no duplicates, stable severities.
  const order = CANONICAL_CUE_ORDER as readonly string[];
  let previousIndex = -1;
  for (const cue of result.cues) {
    const index = order.indexOf(cue.code);
    assert.ok(index >= 0, `unknown cue code: ${cue.code}`);
    assert.ok(index > previousIndex, `cue ${cue.code} is duplicated or out of canonical order`);
    previousIndex = index;
    assert.equal(cue.severity, CUE_SEVERITY[cue.code], `severity mismatch for ${cue.code}`);
    assert.equal(typeof cue.message, 'string');
    assert.ok(cue.message.length > 0);
  }

  const hasCue = (code: CueCode): boolean => codes.includes(code);

  // Cue firing rules that are directly observable from the result.
  assert.equal(hasCue('bom_detected'), dialect.bom === true);
  assert.equal(hasCue('no_delimiter_evidence'), candidates.length === 0);
  assert.equal(hasCue('single_record'), diagnostics.records === 1);
  assert.equal(hasCue('inconsistent_field_counts'), diagnostics.irregularRecords > 0);
  assert.equal(hasCue('blank_rows_ignored'), diagnostics.blankRecordsIgnored > 0);
  assert.equal(hasCue('unclosed_quote'), diagnostics.unclosedQuote === true);
  assert.equal(hasCue('invalid_closing_quote'), diagnostics.invalidClosingQuote === true);
  assert.equal(hasCue('mixed_quote_chars'), diagnostics.mixedQuoteChars === true);
  assert.equal(hasCue('quote_not_observed'), diagnostics.quoteObserved === false);
  assert.equal(hasCue('escape_not_observed'), diagnostics.escapeObserved === false);
  assert.equal(hasCue('mixed_line_endings'), dialect.lineEnding === 'mixed');
  assert.equal(hasCue('no_line_ending'), dialect.lineEnding === 'none');
  assert.equal(hasCue('header_uncertain'), dialect.header === 'uncertain');

  // Diagnostics internal consistency.
  assert.ok(diagnostics.records >= 0);
  assert.ok(diagnostics.consistentRecords >= 0);
  assert.ok(diagnostics.consistentRecords <= diagnostics.records);
  assert.equal(diagnostics.irregularRecords, diagnostics.records - diagnostics.consistentRecords);
  assert.ok(diagnostics.blankRecordsIgnored >= 0);
  assert.ok(diagnostics.modalFieldCount >= 0);
  if (diagnostics.records === 0) {
    assert.equal(diagnostics.modalFieldCount, 0);
    assert.equal(diagnostics.consistentRecords, 0);
  } else {
    assert.ok(diagnostics.modalFieldCount >= 1);
  }
  const signals = diagnostics.headerSignals;
  assert.ok(signals.comparedRows >= 0 && signals.comparedRows <= diagnostics.records);
  assert.ok(signals.headerLikeColumns >= 0);
  assert.ok(signals.dataLikeColumns >= 0);
  assert.ok(signals.neutralColumns >= 0);
  if (signals.comparedRows === 0) {
    assert.equal(signals.headerLikeColumns + signals.dataLikeColumns + signals.neutralColumns, 0);
  }

  // Quote damage and mixed-quote caps.
  if (diagnostics.unclosedQuote || diagnostics.invalidClosingQuote) {
    assert.ok(confidence <= 0.35, 'quote damage must cap confidence at 0.35');
  }
  if (diagnostics.mixedQuoteChars) {
    assert.ok(confidence <= 0.5, 'mixed quote characters must cap confidence at 0.50');
  }

  // Candidate structure and ordering.
  const seenDelimiters = new Set<string>();
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    assert.ok([',', ';', '\t', '|'].includes(candidate.delimiter));
    assert.equal(seenDelimiters.has(candidate.delimiter), false);
    seenDelimiters.add(candidate.delimiter);
    assert.ok(candidate.modalFieldCount >= 2);
    assert.ok(candidate.records >= 1);
    assert.ok(candidate.matchingRecords >= 1);
    assert.ok(candidate.matchingRecords <= candidate.records);
    assert.ok(candidate.score > 0 && candidate.score <= 1);
    assert.equal(candidate.score, round3(candidate.matchingRecords / candidate.records));
    if (i > 0) {
      const previous = candidates[i - 1];
      const cmp =
        candidate.matchingRecords * previous.records -
        previous.matchingRecords * candidate.records;
      assert.ok(cmp <= 0, 'candidates after the winner must be ordered by fit descending');
    }
  }

  if (candidates.length === 0) {
    assert.equal(dialect.delimiter, ',');
    assert.equal(dialect.escape, 'double');
    assert.equal(confidence, 0);
    assert.equal(ambiguous, true);
    assert.equal(band, 'low');
  } else {
    const winner = candidates[0];
    assert.equal(dialect.delimiter, winner.delimiter);
    assert.equal(diagnostics.records, winner.records);
    assert.equal(diagnostics.consistentRecords, winner.matchingRecords);
    assert.equal(diagnostics.modalFieldCount, winner.modalFieldCount);
  }

  // ambiguous_delimiter consistency: never fires while ambiguous is false.
  if (hasCue('ambiguous_delimiter')) {
    assert.ok(candidates.length >= 2);
    assert.equal(ambiguous, true);
    assert.equal(band, 'low');
    assert.ok(confidence <= 0.5);
  }

  // High-band evidence rule: at least two consistent records, clear margin,
  // no quote damage cap, and never the near-tie cue.
  if (band === 'high') {
    assert.ok(confidence >= 0.8);
    assert.ok(diagnostics.records >= 2);
    assert.ok(diagnostics.consistentRecords >= 2);
    assert.equal(diagnostics.unclosedQuote, false);
    assert.equal(diagnostics.invalidClosingQuote, false);
    assert.equal(diagnostics.mixedQuoteChars, false);
    assert.equal(hasCue('ambiguous_delimiter'), false);
    assert.ok(candidates.length >= 1);
    if (candidates.length >= 2) {
      const winner = candidates[0];
      const runnerUp = candidates[1];
      const left = 4 * (winner.matchingRecords * runnerUp.records - runnerUp.matchingRecords * winner.records);
      const right = winner.records * runnerUp.records;
      assert.ok(left >= right, 'high band requires a clear margin over the runner-up');
    }
  }
}
