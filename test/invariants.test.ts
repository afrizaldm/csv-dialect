import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CsvDialectError,
  detectDialect,
  type DetectionResult,
} from '../src/index.js';
import { assertCommonInvariants, cueCodes } from './helpers.js';
import { VECTOR_INPUTS } from './vector-inputs.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, '..');
const fixturesDir = join(repoRoot, 'fixtures');

interface ManifestFixture {
  id: string;
  file: string;
  expectedKind: 'detected' | 'ambiguous' | 'error';
  expected: {
    dialect?: { delimiter: string };
    errorCode?: string;
  };
}

const manifest = JSON.parse(readFileSync(join(fixturesDir, 'manifest.json'), 'utf8')) as {
  fixtures: ManifestFixture[];
};

function fixtureText(file: string): string {
  return readFileSync(join(fixturesDir, file), 'utf8');
}

test('determinism: two calls return deeply equal results for every fixture and vector', () => {
  for (const entry of manifest.fixtures) {
    const text = fixtureText(entry.file);
    if (entry.expectedKind === 'error') {
      let firstCode: string | undefined;
      let secondCode: string | undefined;
      try {
        detectDialect(text);
      } catch (error) {
        if (error instanceof CsvDialectError) firstCode = error.code;
      }
      try {
        detectDialect(text);
      } catch (error) {
        if (error instanceof CsvDialectError) secondCode = error.code;
      }
      assert.equal(firstCode, entry.expected.errorCode);
      assert.equal(secondCode, entry.expected.errorCode);
      continue;
    }
    const first = detectDialect(text);
    const second = detectDialect(text);
    assert.deepEqual(second, first, `fixture ${entry.file} must be deterministic`);
  }
  for (const { id, input } of VECTOR_INPUTS) {
    assert.deepEqual(detectDialect(input), detectDialect(input), `vector ${id} must be deterministic`);
  }
});

test('confidence, band, ambiguous, cue order and severity invariants hold for all results', () => {
  const results: DetectionResult[] = [
    ...VECTOR_INPUTS.map(({ input }) => detectDialect(input)),
    ...manifest.fixtures
      .filter((entry) => entry.expectedKind !== 'error')
      .map((entry) => detectDialect(fixtureText(entry.file))),
  ];

  assert.ok(results.length >= 40);
  let maxConfidence = 0;
  let highCount = 0;
  for (const result of results) {
    assertCommonInvariants(result);
    maxConfidence = Math.max(maxConfidence, result.confidence);
    assert.notEqual(result.confidence, 1);
    assert.ok(result.confidence >= 0 && result.confidence <= 0.99);
    assert.equal(result.ambiguous, result.confidence <= 0.5);
    assert.equal(result.ambiguous, result.band === 'low');
    if (result.ambiguous) {
      assert.equal(result.band, 'low');
      assert.ok(result.confidence <= 0.5);
    } else {
      assert.notEqual(result.band, 'low');
      assert.ok(result.confidence > 0.5);
    }
    const codes = cueCodes(result);
    if (codes.includes('ambiguous_delimiter')) {
      assert.equal(result.ambiguous, true);
      assert.equal(result.band, 'low');
      assert.ok(result.candidates.length >= 1);
    }
    if (result.band === 'high') {
      highCount += 1;
      assert.ok(result.confidence >= 0.8);
      assert.ok(result.diagnostics.records >= 2);
      assert.ok(result.diagnostics.consistentRecords >= 2);
      assert.equal(result.diagnostics.unclosedQuote, false);
      assert.equal(result.diagnostics.invalidClosingQuote, false);
      assert.equal(result.diagnostics.mixedQuoteChars, false);
      assert.equal(codes.includes('ambiguous_delimiter'), false);
    }
  }
  assert.ok(maxConfidence <= 0.99);
  assert.ok(highCount > 0);
});

test('high confidence only appears with at least two consistent records and clear margin', () => {
  const results: DetectionResult[] = [
    ...VECTOR_INPUTS.map(({ input }) => detectDialect(input)),
    ...manifest.fixtures
      .filter((entry) => entry.expectedKind !== 'error')
      .map((entry) => detectDialect(fixtureText(entry.file))),
  ];
  const highResults = results.filter((result) => result.band === 'high');
  assert.ok(highResults.length > 0);
  for (const result of highResults) {
    assert.ok(result.confidence >= 0.8 && result.confidence <= 0.99);
    assert.equal(result.ambiguous, false);
    assert.ok(result.diagnostics.records >= 2);
    assert.ok(result.diagnostics.consistentRecords >= 2);
    assert.equal(result.diagnostics.unclosedQuote, false);
    assert.equal(result.diagnostics.invalidClosingQuote, false);
    assert.equal(result.diagnostics.mixedQuoteChars, false);
    assert.equal(result.cues.some((cue) => cue.code === 'ambiguous_delimiter'), false);
    assert.ok(result.candidates.length >= 1);
    if (result.candidates.length >= 2) {
      const winner = result.candidates[0];
      const runnerUp = result.candidates[1];
      const left = 4 * (winner.matchingRecords * runnerUp.records - runnerUp.matchingRecords * winner.records);
      const right = winner.records * runnerUp.records;
      assert.ok(left >= right, 'high confidence needs an exact raw fit gap of at least 0.25');
    }
  }
});

test('no fixture gets the wrong delimiter at high confidence', () => {
  let highChecked = 0;
  for (const entry of manifest.fixtures) {
    if (entry.expectedKind === 'error') continue;
    const result = detectDialect(fixtureText(entry.file));
    const expectedDelimiter = entry.expected.dialect?.delimiter;
    assert.ok(expectedDelimiter, `fixture ${entry.id} must declare an expected delimiter`);
    if (result.band === 'high') {
      highChecked += 1;
      assert.equal(result.dialect.delimiter, expectedDelimiter, `fixture ${entry.id} wrong delimiter at high confidence`);
      assert.equal(result.ambiguous, false);
    }
    if (entry.expectedKind === 'ambiguous') {
      assert.equal(result.ambiguous, true);
      assert.ok(result.band !== 'high');
      assert.ok(result.confidence <= 0.5);
    }
  }
  assert.ok(highChecked > 0);
});

test('medium band is reachable for an unambiguous ragged sample (0.75, medium, not ambiguous)', () => {
  const result = detectDialect('a,b,c\n1,2,3\n4,5,6\n7,8');
  assert.equal(result.dialect.delimiter, ',');
  assert.equal(result.dialect.header, 'present');
  assert.equal(result.confidence, 0.75);
  assert.equal(result.band, 'medium');
  assert.equal(result.ambiguous, false);
  assert.deepEqual(result.candidates, [
    { delimiter: ',', score: 0.75, modalFieldCount: 3, matchingRecords: 3, records: 4 },
  ]);
  assert.deepEqual(cueCodes(result), ['inconsistent_field_counts', 'quote_not_observed', 'escape_not_observed']);
  assertCommonInvariants(result);
});

test('content damage never throws and stays in the low, ambiguous band with caps', () => {
  const damaged = [
    'id,note\n1,"hello, world\n2,ok', // unclosed quote
    'id,note\n1,"abc"def\n2,ok\n3,fine', // invalid closing quote
    'id,note\n1,"a\n2,b\n3,c', // unclosed quote with more physical lines
    'id,note\n1,"a"x\n2,b\n3,c', // invalid closing quote
  ];
  for (const input of damaged) {
    const result = detectDialect(input);
    assert.equal(result.band, 'low');
    assert.equal(result.ambiguous, true);
    assert.ok(result.confidence <= 0.35);
    assert.ok(result.diagnostics.unclosedQuote || result.diagnostics.invalidClosingQuote);
    assertCommonInvariants(result);
  }
});

test('input gates: boundary "ab" passes; accepted near-boundaries stay distinct', () => {
  assert.doesNotThrow(() => detectDialect('ab'));
  for (const accepted of ['\uFEFFab', 'a,', '\uFEFF ab \n', '\uFEFF\uFEFFa']) {
    assert.doesNotThrow(() => detectDialect(accepted), `expected accepted input ${JSON.stringify(accepted)}`);
  }
  const padded = detectDialect('\uFEFFab');
  assert.equal(padded.dialect.bom, true);
  const secondMark = detectDialect('\uFEFF\uFEFFa');
  assert.equal(secondMark.dialect.bom, true);
  const withDelimiter = detectDialect('a,');
  assert.equal(withDelimiter.dialect.delimiter, ',');
  assert.equal(withDelimiter.diagnostics.records, 1);

  captureStop('\uFEFF\uFEFF', 'ERR_TOO_SHORT');
  captureStop('   ', 'ERR_EMPTY_INPUT');
  captureStop('\uFEFF\t\n', 'ERR_EMPTY_INPUT');
  captureStop('x', 'ERR_TOO_SHORT');
  captureStop(' a ', 'ERR_TOO_SHORT');
});

function captureStop(input: string, expectedCode: string): void {
  let thrown: unknown;
  try {
    detectDialect(input);
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown instanceof CsvDialectError, `expected ${expectedCode} for ${JSON.stringify(input)}`);
  assert.equal(thrown.name, 'CsvDialectError');
  assert.equal(thrown.code, expectedCode);
  assert.ok(thrown.message.length > 0);
}
