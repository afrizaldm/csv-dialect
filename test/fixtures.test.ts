import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CsvDialectError,
  detectDialect,
  type Candidate,
  type ConfidenceBand,
  type CueCode,
  type Dialect,
  type Diagnostics,
} from '../src/index.js';
import { assertCommonInvariants } from './helpers.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, '..');
const fixturesDir = join(repoRoot, 'fixtures');

interface ManifestEntry {
  id: string;
  file: string;
  category: string;
  coverage: string[];
  expectedKind: 'detected' | 'ambiguous' | 'error';
  expected: {
    dialect?: Dialect;
    confidence?: number;
    band?: ConfidenceBand;
    ambiguous?: boolean;
    cues?: CueCode[];
    candidates?: Candidate[];
    diagnostics?: Diagnostics;
    errorCode?: string;
  };
}

interface FixtureManifest {
  fixtureCount: number;
  fixtures: ManifestEntry[];
}

const manifest = JSON.parse(readFileSync(join(fixturesDir, 'manifest.json'), 'utf8')) as FixtureManifest;

const REQUIRED_COVERAGE = [
  'delimiter-comma',
  'delimiter-semicolon',
  'delimiter-tab',
  'delimiter-pipe',
  'decimal-comma-header',
  'decimal-comma-grid-headerless',
  'bom',
  'crlf',
  'lf',
  'quoted-newline',
  'quoted-delimiter',
  'doubled-quote-escape',
  'backslash-escape',
  'single-column',
  'single-column-quoted-comma',
  'headerless-table',
  'single-row',
  'header-present',
  'header-absent',
  'header-uncertain',
  'near-tie',
  'unclosed-quote',
  'ragged-rows',
  'empty-input',
];

function actualFixtureFiles(): string[] {
  return readdirSync(fixturesDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== 'manifest.json')
    .map((entry) => entry.name)
    .sort();
}

test('fixture manifest declares exactly 20 fixture files and every required coverage category', () => {
  const files = actualFixtureFiles();
  assert.equal(manifest.fixtureCount, 20);
  assert.equal(manifest.fixtures.length, 20);
  assert.equal(files.length, 20, `expected 20 fixture files, found ${files.length}`);
  assert.deepEqual(
    files,
    manifest.fixtures.map((entry) => entry.file).sort(),
    'fixture directory files must match manifest entries exactly',
  );

  const ids = new Set(manifest.fixtures.map((entry) => entry.id));
  assert.equal(ids.size, 20, 'fixture ids must be unique');

  const kinds = new Set(manifest.fixtures.map((entry) => entry.expectedKind));
  assert.deepEqual([...kinds].sort(), ['ambiguous', 'detected', 'error']);

  const tags = new Set(manifest.fixtures.flatMap((entry) => entry.coverage));
  for (const required of REQUIRED_COVERAGE) {
    assert.ok(tags.has(required), `fixture corpus is missing required coverage tag: ${required}`);
  }
  for (const entry of manifest.fixtures) {
    assert.ok(entry.category.trim().length > 0);
    assert.ok(entry.coverage.length > 0);
  }
});

for (const entry of manifest.fixtures) {
  test(`fixture ${entry.id} (${entry.file}) matches manifest facts as ${entry.expectedKind}`, () => {
    const text = readFileSync(join(fixturesDir, entry.file), 'utf8');
    if (entry.expectedKind === 'error') {
      assert.equal(typeof entry.expected.errorCode, 'string');
      let thrown: unknown;
      try {
        detectDialect(text);
      } catch (error) {
        thrown = error;
      }
      assert.ok(thrown instanceof CsvDialectError, 'error fixture must throw CsvDialectError');
      assert.equal(thrown.name, 'CsvDialectError');
      assert.equal(thrown.code, entry.expected.errorCode);
      assert.ok(thrown.message.length > 0);
      return;
    }

    const expected = entry.expected;
    assert.ok(expected.dialect);
    assert.equal(typeof expected.confidence, 'number');
    assert.ok(expected.band);
    assert.equal(typeof expected.ambiguous, 'boolean');
    assert.ok(expected.cues);
    assert.ok(expected.candidates);
    assert.ok(expected.diagnostics);

    const result = detectDialect(text);
    assert.deepEqual(result.dialect, expected.dialect);
    assert.equal(result.confidence, expected.confidence);
    assert.equal(result.band, expected.band);
    assert.equal(result.ambiguous, expected.ambiguous);
    assert.deepEqual(result.cues.map((cue) => cue.code), expected.cues);
    assert.deepEqual(result.candidates, expected.candidates);
    assert.deepEqual(result.diagnostics, expected.diagnostics);
    assertCommonInvariants(result);

    if (entry.expectedKind === 'ambiguous') {
      assert.equal(result.ambiguous, true);
      assert.ok(result.confidence <= 0.5);
      assert.equal(result.band, 'low');
    } else {
      assert.equal(result.ambiguous, false);
      assert.ok(result.confidence > 0.5);
    }
  });
}

function countMatchedFixtures(): number {
  let matched = 0;
  for (const entry of manifest.fixtures) {
    const text = readFileSync(join(fixturesDir, entry.file), 'utf8');
    if (entry.expectedKind === 'error') {
      try {
        detectDialect(text);
      } catch (error) {
        if (error instanceof CsvDialectError && error.code === entry.expected.errorCode) matched += 1;
      }
      continue;
    }
    const result = detectDialect(text);
    const expected = entry.expected;
    const ok =
      JSON.stringify(result.dialect) === JSON.stringify(expected.dialect) &&
      result.confidence === expected.confidence &&
      result.band === expected.band &&
      result.ambiguous === expected.ambiguous &&
      JSON.stringify(result.cues.map((cue) => cue.code)) === JSON.stringify(expected.cues) &&
      JSON.stringify(result.candidates) === JSON.stringify(expected.candidates) &&
      JSON.stringify(result.diagnostics) === JSON.stringify(expected.diagnostics);
    if (ok) matched += 1;
  }
  return matched;
}

const matchedFixtures = countMatchedFixtures();
const fixtureSuiteReport = `committed fixture suite: ${matchedFixtures}/20 matched expected dialect/flags`;

test(fixtureSuiteReport, () => {
  // Bun's default test reporter omits passing test names, so print the report
  // computed from the actual fixture results for the Bun test path as well.
  if ('Bun' in globalThis) {
    console.log(fixtureSuiteReport);
  }
  assert.equal(matchedFixtures, 20, fixtureSuiteReport);
});
