import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'csv-parse/sync';
import Papa from 'papaparse';
import {
  detectDialect,
  toCsvParseOptions,
  toPapaparseConfig,
} from '../src/index.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, '..');
const fixturesDir = join(repoRoot, 'fixtures');

function fixture(name: string): string {
  return readFileSync(join(fixturesDir, name), 'utf8');
}

interface ParserCase {
  file: string;
  expected: Array<Record<string, string> | string[]>;
  columns?: string[];
}

const CLEAN_CASES: ParserCase[] = [
  {
    file: '01-comma-clear-header.csv',
    columns: ['order_id', 'customer', 'quantity', 'unit_price'],
    expected: [
      { order_id: 'SO-1041', customer: 'Northwind Traders', quantity: '4', unit_price: '12.50' },
      { order_id: 'SO-1042', customer: 'Contoso Ltd', quantity: '2', unit_price: '7.25' },
      { order_id: 'SO-1043', customer: 'Fabrikam Inc', quantity: '10', unit_price: '0.99' },
    ],
  },
  {
    file: '02-semicolon-decimal-comma-header.csv',
    columns: ['product', 'price', 'stock'],
    expected: [
      { product: 'bread', price: '1,50', stock: '12' },
      { product: 'milk', price: '2,75', stock: '8' },
      { product: 'coffee', price: '3,25', stock: '5' },
    ],
  },
  {
    file: '04-tab-delimited.tsv',
    columns: ['batch', 'station', 'temp_c', 'status'],
    expected: [
      { batch: 'A-100', station: 'North', temp_c: '21.5', status: 'ok' },
      { batch: 'A-101', station: 'South', temp_c: '19.8', status: 'ok' },
      { batch: 'A-102', station: 'East', temp_c: '23.1', status: 'check' },
    ],
  },
  {
    file: '05-pipe-catalog-crlf.csv',
    columns: ['sku', 'name', 'price'],
    expected: [
      { sku: 'P-01', name: 'Bolt', price: '0.50' },
      { sku: 'P-02', name: 'Nut', price: '0.10' },
      { sku: 'P-03', name: 'Washer', price: '0.05' },
    ],
  },
  {
    file: '06-bom-comma-lf.csv',
    columns: ['member_id', 'plan', 'active'],
    expected: [
      { member_id: 'M-01', plan: 'starter', active: 'true' },
      { member_id: 'M-02', plan: 'pro', active: 'false' },
    ],
  },
  {
    file: '07-lf-quoted-newline.csv',
    columns: ['ticket', 'priority', 'summary'],
    expected: [
      { ticket: 'T-100', priority: '2', summary: 'First line\nsecond line' },
      { ticket: 'T-101', priority: '1', summary: 'single line' },
    ],
  },
  {
    file: '08-crlf-comma-escaped-quotes.csv',
    columns: ['id', 'comment'],
    expected: [
      { id: '1', comment: 'She said "ready" twice' },
      { id: '2', comment: 'No quotes here' },
      { id: '3', comment: 'Another "quoted" word' },
    ],
  },
  {
    file: '09-backslash-escape-quotes.csv',
    columns: ['id', 'quote'],
    expected: [
      { id: '1', quote: 'He said "hello" loudly' },
      { id: '2', quote: 'plain text' },
      { id: '3', quote: 'Then "bye" again' },
    ],
  },
  {
    file: '10-quoted-delimiter-comma.csv',
    columns: ['id', 'city', 'address'],
    expected: [
      { id: '1', city: 'Springfield', address: '12 Main St, Apt 4' },
      { id: '2', city: 'Shelbyville', address: '9 Oak Ave, Suite 2' },
      { id: '3', city: 'Ogdenville', address: '77 Pine Rd, Unit 5' },
    ],
  },
  {
    file: '13-headerless-numeric-table.csv',
    expected: [
      ['10', '25', '4'],
      ['12', '30', '5'],
      ['14', '35', '6'],
      ['16', '40', '7'],
    ],
  },
  {
    file: '14-single-row-sample.csv',
    expected: [['SKU-01', 'Widget', '4.50']],
  },
];

for (const parserCase of CLEAN_CASES) {
  test(`csv-parse and Papa Parse both parse ${parserCase.file} with adapter options`, () => {
    const text = fixture(parserCase.file);
    const result = detectDialect(text);
    const csvOptions = toCsvParseOptions(result);
    const papaConfig = toPapaparseConfig(result);

    const csvData = parse(text, csvOptions) as Array<Record<string, string> | string[]>;
    assert.equal(csvData.length, parserCase.expected.length);
    assert.deepEqual(csvData, parserCase.expected);

    const papaOut = Papa.parse<Record<string, string> | string[]>(text, papaConfig);
    assert.deepEqual(papaOut.errors, []);
    assert.equal(papaOut.data.length, parserCase.expected.length);
    assert.deepEqual(papaOut.data, parserCase.expected);

    if (parserCase.columns !== undefined) {
      const columns = parserCase.columns;
      assert.equal(result.dialect.header, 'present');
      assert.equal(csvOptions.columns, true);
      assert.equal(papaConfig.header, true);
      for (const row of csvData) {
        assert.deepEqual(Object.keys(row as Record<string, string>), columns);
      }
      for (const row of papaOut.data) {
        assert.deepEqual(Object.keys(row as Record<string, string>), columns);
      }
    } else {
      assert.notEqual(result.dialect.header, 'present');
      assert.equal(csvOptions.columns, false);
      assert.equal(papaConfig.header, false);
      for (const row of csvData) {
        assert.ok(Array.isArray(row));
      }
      for (const row of papaOut.data) {
        assert.ok(Array.isArray(row));
      }
    }
  });
}

test('BOM never reaches the first column name in either parser', () => {
  const text = fixture('06-bom-comma-lf.csv');
  const result = detectDialect(text);
  assert.equal(result.dialect.bom, true);
  const csvData = parse(text, toCsvParseOptions(result)) as unknown as Array<Record<string, string>>;
  const papaData = Papa.parse<Record<string, string>>(text, toPapaparseConfig(result)).data;
  for (const data of [csvData, papaData]) {
    const firstName = Object.keys(data[0])[0];
    assert.equal(firstName, 'member_id');
    assert.notEqual(firstName.charCodeAt(0), 0xfeff);
  }
});

test('single-row fixture with omitted newline options parses one record in both parsers', () => {
  const text = fixture('14-single-row-sample.csv');
  const result = detectDialect(text);
  assert.equal(result.dialect.lineEnding, 'none');
  const csvOptions = toCsvParseOptions(result);
  const papaConfig = toPapaparseConfig(result);
  assert.equal(Object.hasOwn(csvOptions, 'record_delimiter'), false);
  assert.equal(Object.hasOwn(papaConfig, 'newline'), false);
  assert.deepEqual(parse(text, csvOptions), [['SKU-01', 'Widget', '4.50']]);
  const papaOut = Papa.parse(text, papaConfig);
  assert.deepEqual(papaOut.errors, []);
  assert.deepEqual(papaOut.data, [['SKU-01', 'Widget', '4.50']]);
});

test('D18 and D20 single-quote dialects parse cleanly in both pinned parsers with active-quote escape', () => {
  const D18 = "name;note\nAlice;'a;b'\nBob;'c;d'\nCara;'e;f'";
  const d18Result = detectDialect(D18);
  assert.equal(d18Result.dialect.quote, "'");
  assert.equal(d18Result.dialect.escape, 'double');
  const d18Csv = toCsvParseOptions(d18Result);
  const d18Papa = toPapaparseConfig(d18Result);
  assert.equal(d18Csv.quote, "'");
  assert.equal(d18Csv.escape, "'");
  assert.equal(d18Papa.quoteChar, "'");
  assert.equal(d18Papa.escapeChar, "'");
  const d18Expected = [
    ['name', 'note'],
    ['Alice', 'a;b'],
    ['Bob', 'c;d'],
    ['Cara', 'e;f'],
  ];
  assert.deepEqual(parse(D18, d18Csv), d18Expected);
  const d18PapaOut = Papa.parse(D18, d18Papa);
  assert.deepEqual(d18PapaOut.errors, []);
  assert.deepEqual(d18PapaOut.data, d18Expected);

  // Doubled-quote style maps escape/escapeChar to the active quote character,
  // so a single-quote dialect sends "'" rather than '"'. No relax or repair
  // option is added.
  const D20 = "id,note\n1,'it''s, fine'\n2,'ok'\n3,'yes'";
  const d20Result = detectDialect(D20);
  assert.equal(d20Result.dialect.quote, "'");
  assert.equal(d20Result.dialect.escape, 'double');
  assert.equal(d20Result.dialect.header, 'present');
  assert.equal(d20Result.dialect.lineEnding, 'lf');
  const d20Csv = toCsvParseOptions(d20Result);
  const d20Papa = toPapaparseConfig(d20Result);
  assert.equal(d20Csv.quote, "'");
  assert.equal(d20Csv.escape, "'");
  assert.equal(d20Papa.quoteChar, "'");
  assert.equal(d20Papa.escapeChar, "'");

  const d20Expected = [
    { id: '1', note: "it's, fine" },
    { id: '2', note: 'ok' },
    { id: '3', note: 'yes' },
  ];
  assert.deepEqual(parse(D20, d20Csv), d20Expected);
  const d20PapaOut = Papa.parse<Record<string, string>>(D20, d20Papa);
  assert.deepEqual(d20PapaOut.errors, []);
  assert.deepEqual(d20PapaOut.data, d20Expected);
});

test('pinned parser finding: mixed CRLF/LF with omitted newline key is not split consistently', () => {
  const D16 = 'id,name\r\n1,Alice\n2,Bob\r\n3,Cara';
  const result = detectDialect(D16);
  assert.equal(result.dialect.lineEnding, 'mixed');
  const csvOptions = toCsvParseOptions(result);
  const papaConfig = toPapaparseConfig(result);
  assert.equal(Object.hasOwn(csvOptions, 'record_delimiter'), false);
  assert.equal(Object.hasOwn(papaConfig, 'newline'), false);

  assert.throws(
    () => parse(D16, csvOptions),
    (error: unknown) => {
      if (!(error instanceof Error)) return false;
      const code = (error as Error & { code?: string }).code;
      return (
        typeof code === 'string' &&
        code.startsWith('CSV_RECORD_INCONSISTENT_') &&
        /Invalid Record Length/i.test(error.message)
      );
    },
    'csv-parse 7.0.3 with auto-detected mixed endings raises an inconsistent record length error',
  );
  const papaOut = Papa.parse<Record<string, string>>(D16, papaConfig);
  assert.equal(papaOut.errors.length > 0, true);
  assert.notEqual(papaOut.data.length, 3);
});

test('pinned parser limitation: Papa Parse keeps an empty row after a trailing newline without skipEmptyLines', () => {
  const text = '1,2\n3,4\n';
  const result = detectDialect(text);
  assert.equal(result.dialect.header, 'absent');
  const csvOptions = toCsvParseOptions(result);
  const papaConfig = toPapaparseConfig(result);
  assert.deepEqual(parse(text, csvOptions), [
    ['1', '2'],
    ['3', '4'],
  ]);
  const papaOut = Papa.parse(text, papaConfig);
  assert.deepEqual(papaOut.data, [['1', '2'], ['3', '4'], ['']]);
});
