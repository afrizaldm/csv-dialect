import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  detectDialect,
  toCsvParseOptions,
  toPapaparseConfig,
  type CsvParseOptions,
  type Delimiter,
  type DetectionResult,
  type EscapeStyle,
  type HeaderState,
  type LineEnding,
  type PapaparseConfig,
  type QuoteChar,
} from '../src/index.js';
import { deepFreeze } from './helpers.js';
import { VECTOR_INPUTS } from './vector-inputs.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, '..');
const fixturesDir = join(repoRoot, 'fixtures');

const FORBIDDEN_KEYS = [
  'relax_quotes',
  'relax_column_count',
  'skip_empty_lines',
  'skipEmptyLines',
  'relax',
  'skip',
  'repair',
  'trim',
  'cast',
  'dynamicTyping',
  'comment',
  'raw',
  'info',
];

const DELIMITERS: Delimiter[] = [',', ';', '\t', '|'];
const QUOTES: QuoteChar[] = ['"', "'"];
const ESCAPES: EscapeStyle[] = ['double', 'backslash'];
const LINE_ENDINGS: LineEnding[] = ['crlf', 'lf', 'cr', 'mixed', 'none'];
const HEADERS: HeaderState[] = ['present', 'absent', 'uncertain'];

function expectedRecordDelimiter(lineEnding: LineEnding): '\r\n' | '\n' | '\r' | undefined {
  if (lineEnding === 'crlf') return '\r\n';
  if (lineEnding === 'lf') return '\n';
  if (lineEnding === 'cr') return '\r';
  return undefined;
}

function expectedCsvParseKeys(lineEnding: LineEnding): string[] {
  const keys = ['bom', 'delimiter', 'quote', 'escape', 'columns'];
  if (expectedRecordDelimiter(lineEnding) !== undefined) keys.push('record_delimiter');
  return keys.sort();
}

function expectedPapaparseKeys(lineEnding: LineEnding): string[] {
  const keys = ['delimiter', 'quoteChar', 'escapeChar', 'header'];
  if (expectedRecordDelimiter(lineEnding) !== undefined) keys.push('newline');
  return keys.sort();
}

const fixtureManifest = JSON.parse(readFileSync(join(fixturesDir, 'manifest.json'), 'utf8')) as {
  fixtures: Array<{ id: string; file: string; expectedKind: 'detected' | 'ambiguous' | 'error' }>;
};

test('adapters return exact key sets, fresh plain objects, and never mutate any result', () => {
  const cases: Array<{ label: string; result: DetectionResult }> = [
    ...VECTOR_INPUTS.map(({ id, input }) => ({ label: id, result: detectDialect(input) })),
    ...fixtureManifest.fixtures
      .filter((entry) => entry.expectedKind !== 'error')
      .map((entry) => ({
        label: entry.id,
        result: detectDialect(readFileSync(join(fixturesDir, entry.file), 'utf8')),
      })),
  ];

  for (const { label, result } of cases) {
    const snapshot = structuredClone(result);
    deepFreeze(result);

    const csvOptions = toCsvParseOptions(result) as CsvParseOptions;
    const csvOptionsAgain = toCsvParseOptions(result) as CsvParseOptions;
    const papaConfig = toPapaparseConfig(result) as PapaparseConfig;
    const papaConfigAgain = toPapaparseConfig(result) as PapaparseConfig;

    assert.notEqual(csvOptions, csvOptionsAgain, `${label}: csv-parse adapter must return a fresh object`);
    assert.notEqual(papaConfig, papaConfigAgain, `${label}: Papa adapter must return a fresh object`);
    assert.deepEqual(csvOptionsAgain, csvOptions, `${label}: csv-parse adapter must be deterministic`);
    assert.deepEqual(papaConfigAgain, papaConfig, `${label}: Papa adapter must be deterministic`);
    assert.equal(Object.getPrototypeOf(csvOptions), Object.prototype);
    assert.equal(Object.getPrototypeOf(papaConfig), Object.prototype);

    assert.deepEqual(Object.keys(csvOptions).sort(), expectedCsvParseKeys(result.dialect.lineEnding), `${label}: csv-parse keys`);
    assert.deepEqual(Object.keys(papaConfig).sort(), expectedPapaparseKeys(result.dialect.lineEnding), `${label}: Papa keys`);
    for (const value of [...Object.values(csvOptions), ...Object.values(papaConfig)]) {
      assert.notEqual(value, undefined);
    }
    for (const key of FORBIDDEN_KEYS) {
      assert.equal(Object.hasOwn(csvOptions, key), false, `${label}: forbidden csv-parse key ${key}`);
      assert.equal(Object.hasOwn(papaConfig, key), false, `${label}: forbidden Papa key ${key}`);
    }
    assert.equal(Object.hasOwn(papaConfig, 'bom'), false, `${label}: Papa config must never contain bom`);
    if (result.dialect.lineEnding === 'mixed' || result.dialect.lineEnding === 'none') {
      assert.equal(Object.hasOwn(csvOptions, 'record_delimiter'), false);
      assert.equal(Object.hasOwn(papaConfig, 'newline'), false);
    }

    const expectedEscape = result.dialect.escape === 'backslash' ? '\\' : result.dialect.quote;
    assert.equal(csvOptions.bom, result.dialect.bom);
    assert.equal(csvOptions.delimiter, result.dialect.delimiter);
    assert.equal(csvOptions.quote, result.dialect.quote);
    assert.equal(csvOptions.escape, expectedEscape);
    assert.equal(csvOptions.columns, result.dialect.header === 'present');
    assert.equal(csvOptions.record_delimiter, expectedRecordDelimiter(result.dialect.lineEnding));

    assert.equal(papaConfig.delimiter, result.dialect.delimiter);
    assert.equal(papaConfig.quoteChar, result.dialect.quote);
    assert.equal(papaConfig.escapeChar, expectedEscape);
    assert.equal(papaConfig.header, result.dialect.header === 'present');
    assert.equal(papaConfig.newline, expectedRecordDelimiter(result.dialect.lineEnding));

    assert.deepEqual(result, snapshot, `${label}: detection result must not be mutated`);
  }
});

test('mapping table covers every delimiter, quote, escape, bom, line ending, and header value', () => {
  let combinations = 0;
  for (const delimiter of DELIMITERS) {
    for (const quote of QUOTES) {
      for (const escape of ESCAPES) {
        for (const bom of [false, true]) {
          for (const lineEnding of LINE_ENDINGS) {
            for (const header of HEADERS) {
              combinations += 1;
              const detection = {
                dialect: { delimiter, quote, escape, bom, lineEnding, header },
              } as unknown as DetectionResult;
              const before = JSON.stringify(detection);

              const csvOptions = toCsvParseOptions(detection);
              const papaConfig = toPapaparseConfig(detection);
              const expectedEscape = escape === 'backslash' ? '\\' : quote;
              const recordDelimiter = expectedRecordDelimiter(lineEnding);

              const expectedCsv: CsvParseOptions = {
                bom,
                delimiter,
                quote,
                escape: expectedEscape,
                columns: header === 'present',
              };
              if (recordDelimiter !== undefined) expectedCsv.record_delimiter = recordDelimiter;
              assert.deepEqual(csvOptions, expectedCsv);
              assert.deepEqual(Object.keys(csvOptions).sort(), expectedCsvParseKeys(lineEnding));
              assert.equal(
                Object.hasOwn(csvOptions, 'record_delimiter'),
                recordDelimiter !== undefined,
              );
              assert.equal(csvOptions.columns, header === 'present');

              const expectedPapa: PapaparseConfig = {
                delimiter,
                quoteChar: quote,
                escapeChar: expectedEscape,
                header: header === 'present',
              };
              if (recordDelimiter !== undefined) expectedPapa.newline = recordDelimiter;
              assert.deepEqual(papaConfig, expectedPapa);
              assert.deepEqual(Object.keys(papaConfig).sort(), expectedPapaparseKeys(lineEnding));
              assert.equal(Object.hasOwn(papaConfig, 'newline'), recordDelimiter !== undefined);
              assert.equal(Object.hasOwn(papaConfig, 'bom'), false);
              assert.equal(papaConfig.header, header === 'present');

              assert.deepEqual(toCsvParseOptions(detection), csvOptions);
              assert.deepEqual(toPapaparseConfig(detection), papaConfig);
              assert.equal(JSON.stringify(detection), before);
            }
          }
        }
      }
    }
  }
  assert.equal(combinations, 4 * 2 * 2 * 2 * 5 * 3);
});

test('header uncertain maps to false in both adapters without lowering confidence', () => {
  const unclear = detectDialect(readFileSync(join(fixturesDir, '15-unclear-header-all-text.csv'), 'utf8'));
  assert.equal(unclear.dialect.header, 'uncertain');
  assert.equal(unclear.confidence, 0.99);
  assert.equal(unclear.ambiguous, false);
  assert.equal(unclear.cues.some((cue) => cue.code === 'header_uncertain'), true);
  const csvUnclear = toCsvParseOptions(unclear);
  const papaUnclear = toPapaparseConfig(unclear);
  assert.equal(csvUnclear.columns, false);
  assert.equal(papaUnclear.header, false);

  const headerless = detectDialect(readFileSync(join(fixturesDir, '13-headerless-numeric-table.csv'), 'utf8'));
  assert.equal(headerless.dialect.header, 'absent');
  assert.equal(toCsvParseOptions(headerless).columns, false);
  assert.equal(toPapaparseConfig(headerless).header, false);

  const withHeader = detectDialect(readFileSync(join(fixturesDir, '01-comma-clear-header.csv'), 'utf8'));
  assert.equal(withHeader.dialect.header, 'present');
  assert.equal(toCsvParseOptions(withHeader).columns, true);
  assert.equal(toPapaparseConfig(withHeader).header, true);
});
