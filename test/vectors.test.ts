import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CsvDialectError,
  detectDialect,
  toCsvParseOptions,
  toPapaparseConfig,
  type Candidate,
  type ConfidenceBand,
  type CsvDialectErrorCode,
  type CsvParseOptions,
  type CueCode,
  type Delimiter,
  type Diagnostics,
  type EscapeStyle,
  type HeaderState,
  type LineEnding,
  type PapaparseConfig,
  type QuoteChar,
} from '../src/index.js';
import {
  CUE_SEVERITY,
  assertCommonInvariants,
  cueCodes,
  deepFreeze,
} from './helpers.js';

interface VectorSpec {
  id: string;
  input: string;
  dialect: {
    delimiter: Delimiter;
    quote: QuoteChar;
    escape: EscapeStyle;
    bom: boolean;
    lineEnding: LineEnding;
    header: HeaderState;
  };
  confidence: number;
  band: ConfidenceBand;
  ambiguous: boolean;
  cues: CueCode[];
  candidates: Candidate[];
  diagnostics: Diagnostics;
}

function candidate(
  delimiter: Delimiter,
  score: number,
  modalFieldCount: number,
  matchingRecords: number,
  records: number,
): Candidate {
  return { delimiter, score, modalFieldCount, matchingRecords, records };
}

function diagnostics(
  records: number,
  consistentRecords: number,
  modalFieldCount: number,
  blankRecordsIgnored: number,
  flags: {
    quoteObserved: boolean;
    escapeObserved: boolean;
    mixedQuoteChars?: boolean;
    unclosedQuote?: boolean;
    invalidClosingQuote?: boolean;
  },
  signals: [number, number, number, number],
): Diagnostics {
  return {
    records,
    consistentRecords,
    irregularRecords: records - consistentRecords,
    modalFieldCount,
    blankRecordsIgnored,
    quoteObserved: flags.quoteObserved,
    escapeObserved: flags.escapeObserved,
    mixedQuoteChars: flags.mixedQuoteChars ?? false,
    unclosedQuote: flags.unclosedQuote ?? false,
    invalidClosingQuote: flags.invalidClosingQuote ?? false,
    headerSignals: {
      headerLikeColumns: signals[0],
      dataLikeColumns: signals[1],
      neutralColumns: signals[2],
      comparedRows: signals[3],
    },
  };
}

const VECTORS: VectorSpec[] = [
  {
    id: 'D01',
    input: 'id,name,amount\n1,Alice,12.50\n2,Bob,7.00\n3,Cara,19.99',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'lf', header: 'present' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: ['quote_not_observed', 'escape_not_observed'],
    candidates: [candidate(',', 1, 3, 4, 4)],
    diagnostics: diagnostics(4, 4, 3, 0, { quoteObserved: false, escapeObserved: false }, [2, 0, 1, 3]),
  },
  {
    id: 'D02',
    input: 'produk;harga;stok\nroti;1,5;10\nteh;2,75;20\nkopi;3,5;5',
    dialect: { delimiter: ';', quote: '"', escape: 'double', bom: false, lineEnding: 'lf', header: 'present' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: ['decimal_comma_suspected', 'quote_not_observed', 'escape_not_observed'],
    candidates: [candidate(';', 1, 3, 4, 4), candidate(',', 0.75, 2, 3, 4)],
    diagnostics: diagnostics(4, 4, 3, 0, { quoteObserved: false, escapeObserved: false }, [2, 0, 1, 3]),
  },
  {
    id: 'D03',
    input: 'order\tcustomer\tqty\nA-100\tAcme Corp\t4\nA-101\tGlobex\t12',
    dialect: { delimiter: '\t', quote: '"', escape: 'double', bom: false, lineEnding: 'lf', header: 'present' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: ['quote_not_observed', 'escape_not_observed'],
    candidates: [candidate('\t', 1, 3, 3, 3)],
    diagnostics: diagnostics(3, 3, 3, 0, { quoteObserved: false, escapeObserved: false }, [1, 0, 2, 2]),
  },
  {
    id: 'D04',
    input: 'code\u007Clabel\u007Cprice\r\nP1\u007CBolt\u007C0.50\r\nP2\u007CNut\u007C0.10\r\nP3\u007CWasher\u007C0.05',
    dialect: { delimiter: '|', quote: '"', escape: 'double', bom: false, lineEnding: 'crlf', header: 'present' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: ['quote_not_observed', 'escape_not_observed'],
    candidates: [candidate('|', 1, 3, 4, 4)],
    diagnostics: diagnostics(4, 4, 3, 0, { quoteObserved: false, escapeObserved: false }, [1, 0, 2, 3]),
  },
  {
    id: 'D05',
    input: '\uFEFFid,name\n1,Alice\n2,Bob',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: true, lineEnding: 'lf', header: 'present' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: ['bom_detected', 'quote_not_observed', 'escape_not_observed'],
    candidates: [candidate(',', 1, 2, 3, 3)],
    diagnostics: diagnostics(3, 3, 2, 0, { quoteObserved: false, escapeObserved: false }, [1, 0, 1, 2]),
  },
  {
    id: 'D06',
    input: 'id,note\r\n1,"line one\nline two"\r\n2,plain\r\n',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'crlf', header: 'present' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: ['escape_not_observed'],
    candidates: [candidate(',', 1, 2, 3, 3)],
    diagnostics: diagnostics(3, 3, 2, 0, { quoteObserved: true, escapeObserved: false }, [1, 0, 1, 2]),
  },
  {
    id: 'D07',
    input: 'name,quote\nAlice,"She said ""hi"", today"\nBob,"plain"\nCara,"a ""b"" c"',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'lf', header: 'uncertain' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: ['header_uncertain'],
    candidates: [candidate(',', 1, 2, 4, 4)],
    diagnostics: diagnostics(4, 4, 2, 0, { quoteObserved: true, escapeObserved: true }, [0, 0, 2, 3]),
  },
  {
    id: 'D08',
    input: 'name\nAlice\nBob\nCara',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'lf', header: 'uncertain' },
    confidence: 0,
    band: 'low',
    ambiguous: true,
    cues: ['no_delimiter_evidence', 'quote_not_observed', 'escape_not_observed', 'header_uncertain'],
    candidates: [],
    diagnostics: diagnostics(4, 4, 1, 0, { quoteObserved: false, escapeObserved: false }, [0, 0, 1, 3]),
  },
  {
    id: 'D09',
    input: 'a,b;c\nd,e;f\ng,h;i',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'lf', header: 'uncertain' },
    confidence: 0,
    band: 'low',
    ambiguous: true,
    cues: ['ambiguous_delimiter', 'quote_not_observed', 'escape_not_observed', 'header_uncertain'],
    candidates: [candidate(',', 1, 2, 3, 3), candidate(';', 1, 2, 3, 3)],
    diagnostics: diagnostics(3, 3, 2, 0, { quoteObserved: false, escapeObserved: false }, [0, 0, 2, 2]),
  },
  {
    id: 'D10',
    input: 'id,name,amount\n1,Alice,10\n2,Bob,20\n\n3,Cara\n4,Dan,40\n5,Eve,50\n6,Frank,60',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'lf', header: 'present' },
    confidence: 0.857,
    band: 'high',
    ambiguous: false,
    cues: ['inconsistent_field_counts', 'blank_rows_ignored', 'quote_not_observed', 'escape_not_observed'],
    candidates: [candidate(',', 0.857, 3, 6, 7)],
    diagnostics: diagnostics(7, 6, 3, 1, { quoteObserved: false, escapeObserved: false }, [2, 0, 1, 5]),
  },
  {
    id: 'D11',
    input: 'a,b,c',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'none', header: 'uncertain' },
    confidence: 0.5,
    band: 'low',
    ambiguous: true,
    cues: ['single_record', 'quote_not_observed', 'escape_not_observed', 'no_line_ending', 'header_uncertain'],
    candidates: [candidate(',', 1, 3, 1, 1)],
    diagnostics: diagnostics(1, 1, 3, 0, { quoteObserved: false, escapeObserved: false }, [0, 0, 0, 0]),
  },
  {
    id: 'D12',
    input: 'a,b\n1,2',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'lf', header: 'present' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: ['quote_not_observed', 'escape_not_observed'],
    candidates: [candidate(',', 1, 2, 2, 2)],
    diagnostics: diagnostics(2, 2, 2, 0, { quoteObserved: false, escapeObserved: false }, [2, 0, 0, 1]),
  },
  {
    id: 'D13',
    input: 'id,note\n1,"hello, world\n2,ok',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'lf', header: 'uncertain' },
    confidence: 0.35,
    band: 'low',
    ambiguous: true,
    cues: ['single_record', 'unclosed_quote', 'escape_not_observed', 'header_uncertain'],
    candidates: [candidate(',', 1, 2, 1, 1)],
    diagnostics: diagnostics(
      1,
      1,
      2,
      0,
      { quoteObserved: true, escapeObserved: false, unclosedQuote: true },
      [0, 0, 0, 0],
    ),
  },
  {
    id: 'D14',
    input: 'id,note\n1,"abc"def\n2,ok\n3,fine',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'lf', header: 'present' },
    confidence: 0.35,
    band: 'low',
    ambiguous: true,
    cues: ['invalid_closing_quote', 'escape_not_observed'],
    candidates: [candidate(',', 1, 2, 4, 4)],
    diagnostics: diagnostics(
      4,
      4,
      2,
      0,
      { quoteObserved: true, escapeObserved: false, invalidClosingQuote: true },
      [1, 0, 1, 3],
    ),
  },
  {
    id: 'D15',
    input: 'id,quote\n1,"She said \\"hi\\""\n2,"plain"\n3,"a \\"b\\" c"',
    dialect: { delimiter: ',', quote: '"', escape: 'backslash', bom: false, lineEnding: 'lf', header: 'present' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: [],
    candidates: [candidate(',', 1, 2, 4, 4)],
    diagnostics: diagnostics(4, 4, 2, 0, { quoteObserved: true, escapeObserved: true }, [1, 0, 1, 3]),
  },
  {
    id: 'D16',
    input: 'id,name\r\n1,Alice\n2,Bob\r\n3,Cara',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'mixed', header: 'present' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: ['quote_not_observed', 'escape_not_observed', 'mixed_line_endings'],
    candidates: [candidate(',', 1, 2, 4, 4)],
    diagnostics: diagnostics(4, 4, 2, 0, { quoteObserved: false, escapeObserved: false }, [1, 0, 1, 3]),
  },
  {
    id: 'D17',
    input: 'a,b\r1,2\r3,4',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'cr', header: 'present' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: ['quote_not_observed', 'escape_not_observed'],
    candidates: [candidate(',', 1, 2, 3, 3)],
    diagnostics: diagnostics(3, 3, 2, 0, { quoteObserved: false, escapeObserved: false }, [2, 0, 0, 2]),
  },
  {
    id: 'D18',
    input: "name;note\nAlice;'a;b'\nBob;'c;d'\nCara;'e;f'",
    dialect: { delimiter: ';', quote: "'", escape: 'double', bom: false, lineEnding: 'lf', header: 'uncertain' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: ['escape_not_observed', 'header_uncertain'],
    candidates: [candidate(';', 1, 2, 4, 4)],
    diagnostics: diagnostics(4, 4, 2, 0, { quoteObserved: true, escapeObserved: false }, [0, 0, 2, 3]),
  },
  {
    id: 'D19',
    input: '1,2\n3,4\n5,6',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'lf', header: 'absent' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: ['quote_not_observed', 'escape_not_observed'],
    candidates: [candidate(',', 1, 2, 3, 3)],
    diagnostics: diagnostics(3, 3, 2, 0, { quoteObserved: false, escapeObserved: false }, [0, 2, 0, 2]),
  },
  {
    id: 'D20',
    input: "id,note\n1,'it''s, fine'\n2,'ok'\n3,'yes'",
    dialect: { delimiter: ',', quote: "'", escape: 'double', bom: false, lineEnding: 'lf', header: 'present' },
    confidence: 0.99,
    band: 'high',
    ambiguous: false,
    cues: [],
    candidates: [candidate(',', 1, 2, 4, 4)],
    diagnostics: diagnostics(4, 4, 2, 0, { quoteObserved: true, escapeObserved: true }, [1, 0, 1, 3]),
  },
  {
    id: 'D21',
    input: '1,23;4,56\n7,89;1,01',
    dialect: { delimiter: ';', quote: '"', escape: 'double', bom: false, lineEnding: 'lf', header: 'absent' },
    confidence: 0,
    band: 'low',
    ambiguous: true,
    cues: ['ambiguous_delimiter', 'decimal_comma_suspected', 'quote_not_observed', 'escape_not_observed'],
    candidates: [candidate(';', 1, 2, 2, 2), candidate(',', 1, 3, 2, 2)],
    diagnostics: diagnostics(2, 2, 2, 0, { quoteObserved: false, escapeObserved: false }, [0, 2, 0, 1]),
  },
  {
    id: 'D22',
    input: '"Doe, John"\n"Smith, Jane"\n"Lee, Ann"',
    dialect: { delimiter: ',', quote: '"', escape: 'double', bom: false, lineEnding: 'lf', header: 'uncertain' },
    confidence: 0,
    band: 'low',
    ambiguous: true,
    cues: ['no_delimiter_evidence', 'escape_not_observed', 'header_uncertain'],
    candidates: [],
    diagnostics: diagnostics(3, 3, 1, 0, { quoteObserved: true, escapeObserved: false }, [0, 0, 1, 2]),
  },
];

const ADAPTER_EXPECTATIONS: Record<string, { csvParse: CsvParseOptions; papa: PapaparseConfig }> = {
  D01: {
    csvParse: { bom: false, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\n', columns: true },
    papa: { delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '"', header: true },
  },
  D02: {
    csvParse: { bom: false, delimiter: ';', quote: '"', escape: '"', record_delimiter: '\n', columns: true },
    papa: { delimiter: ';', newline: '\n', quoteChar: '"', escapeChar: '"', header: true },
  },
  D05: {
    csvParse: { bom: true, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\n', columns: true },
    papa: { delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '"', header: true },
  },
  D06: {
    csvParse: { bom: false, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\r\n', columns: true },
    papa: { delimiter: ',', newline: '\r\n', quoteChar: '"', escapeChar: '"', header: true },
  },
  D07: {
    csvParse: { bom: false, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\n', columns: false },
    papa: { delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '"', header: false },
  },
  D10: {
    csvParse: { bom: false, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\n', columns: true },
    papa: { delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '"', header: true },
  },
  D11: {
    csvParse: { bom: false, delimiter: ',', quote: '"', escape: '"', columns: false },
    papa: { delimiter: ',', quoteChar: '"', escapeChar: '"', header: false },
  },
  D13: {
    csvParse: { bom: false, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\n', columns: false },
    papa: { delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '"', header: false },
  },
  D15: {
    csvParse: { bom: false, delimiter: ',', quote: '"', escape: '\\', record_delimiter: '\n', columns: true },
    papa: { delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '\\', header: true },
  },
  D16: {
    csvParse: { bom: false, delimiter: ',', quote: '"', escape: '"', columns: true },
    papa: { delimiter: ',', quoteChar: '"', escapeChar: '"', header: true },
  },
  D18: {
    csvParse: { bom: false, delimiter: ';', quote: "'", escape: "'", record_delimiter: '\n', columns: false },
    papa: { delimiter: ';', newline: '\n', quoteChar: "'", escapeChar: "'", header: false },
  },
  D20: {
    csvParse: { bom: false, delimiter: ',', quote: "'", escape: "'", record_delimiter: '\n', columns: true },
    papa: { delimiter: ',', newline: '\n', quoteChar: "'", escapeChar: "'", header: true },
  },
  D21: {
    csvParse: { bom: false, delimiter: ';', quote: '"', escape: '"', record_delimiter: '\n', columns: false },
    papa: { delimiter: ';', newline: '\n', quoteChar: '"', escapeChar: '"', header: false },
  },
  D22: {
    csvParse: { bom: false, delimiter: ',', quote: '"', escape: '"', record_delimiter: '\n', columns: false },
    papa: { delimiter: ',', newline: '\n', quoteChar: '"', escapeChar: '"', header: false },
  },
};

function captureError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  assert.fail('expected the call to throw');
}

function assertStopError(error: unknown, code: CsvDialectErrorCode): void {
  assert.ok(error instanceof CsvDialectError, 'error must be instanceof CsvDialectError');
  assert.equal(error.name, 'CsvDialectError');
  assert.equal(error.code, code);
  assert.equal(typeof error.message, 'string');
  assert.ok(error.message.length > 0);
}

function callDetectUnsafe(value: unknown): unknown {
  return (detectDialect as unknown as (input: unknown) => unknown)(value);
}

for (const vector of VECTORS) {
  test(`vector ${vector.id} matches contract result and invariants`, () => {
    const result = detectDialect(vector.input);
    assert.deepEqual(result.dialect, vector.dialect);
    assert.equal(result.confidence, vector.confidence);
    assert.equal(result.band, vector.band);
    assert.equal(result.ambiguous, vector.ambiguous);
    assert.deepEqual(cueCodes(result), vector.cues);
    assert.deepEqual(result.candidates, vector.candidates);
    assert.deepEqual(result.diagnostics, vector.diagnostics);
    for (const cue of result.cues) {
      assert.equal(cue.severity, CUE_SEVERITY[cue.code]);
    }
    assertCommonInvariants(result);
  });
}

test('cue severity table matches contract for all 15 codes', () => {
  const expectedInfo: CueCode[] = [
    'bom_detected',
    'decimal_comma_suspected',
    'blank_rows_ignored',
    'quote_not_observed',
    'escape_not_observed',
    'no_line_ending',
  ];
  assert.equal(Object.keys(CUE_SEVERITY).length, 15);
  for (const [code, severity] of Object.entries(CUE_SEVERITY)) {
    assert.equal(severity, expectedInfo.includes(code as CueCode) ? 'info' : 'warning');
  }
});

for (const [id, expected] of Object.entries(ADAPTER_EXPECTATIONS)) {
  test(`vector ${id} adapter objects match contract table 5.3 exactly`, () => {
    const vector = VECTORS.find((entry) => entry.id === id);
    assert.ok(vector, `missing vector ${id}`);
    const result = detectDialect(vector.input);
    const csvParse = toCsvParseOptions(result);
    const papa = toPapaparseConfig(result);
    assert.deepEqual(csvParse, expected.csvParse);
    assert.deepEqual(papa, expected.papa);
    assert.deepEqual(Object.keys(csvParse).sort(), Object.keys(expected.csvParse).sort());
    assert.deepEqual(Object.keys(papa).sort(), Object.keys(expected.papa).sort());
    if (id === 'D05') {
      assert.equal(Object.hasOwn(papa, 'bom'), false);
    }
    if (id === 'D11' || id === 'D16') {
      assert.equal(Object.hasOwn(csvParse, 'record_delimiter'), false);
      assert.equal(Object.hasOwn(papa, 'newline'), false);
    }
  });
}

test('E01 detectDialect rejects non-string input with CsvDialectError ERR_INVALID_INPUT', () => {
  const badInputs: unknown[] = [123, null, undefined, ['a,b'], {}, new String('a,b')];
  for (const value of badInputs) {
    const error = captureError(() => callDetectUnsafe(value));
    assertStopError(error, 'ERR_INVALID_INPUT');
    assert.equal(error instanceof CsvDialectError, true);
  }
});

test('E02 empty string throws CsvDialectError ERR_EMPTY_INPUT', () => {
  assertStopError(captureError(() => detectDialect('')), 'ERR_EMPTY_INPUT');
});

test('E03 whitespace-only input throws CsvDialectError ERR_EMPTY_INPUT', () => {
  assertStopError(captureError(() => detectDialect('   \n\t\r\n')), 'ERR_EMPTY_INPUT');
});

test('E04 BOM-only and BOM-plus-whitespace throw ERR_EMPTY_INPUT', () => {
  assertStopError(captureError(() => detectDialect('\uFEFF')), 'ERR_EMPTY_INPUT');
  assertStopError(captureError(() => detectDialect('\uFEFF \n\t')), 'ERR_EMPTY_INPUT');
});

test('E05 single non-whitespace character throws ERR_TOO_SHORT', () => {
  for (const input of ['a', ' a \n', '\uFEFFa']) {
    assertStopError(captureError(() => detectDialect(input)), 'ERR_TOO_SHORT');
  }
});

test('E06 two-character input "ab" is the accepted boundary with exact result', () => {
  const result = detectDialect('ab');
  assert.deepEqual(result.dialect, {
    delimiter: ',',
    quote: '"',
    escape: 'double',
    bom: false,
    lineEnding: 'none',
    header: 'uncertain',
  });
  assert.equal(result.confidence, 0);
  assert.equal(result.band, 'low');
  assert.equal(result.ambiguous, true);
  assert.deepEqual(cueCodes(result), [
    'no_delimiter_evidence',
    'single_record',
    'quote_not_observed',
    'escape_not_observed',
    'no_line_ending',
    'header_uncertain',
  ]);
  assert.deepEqual(result.candidates, []);
  assert.deepEqual(result.diagnostics, {
    records: 1,
    consistentRecords: 1,
    irregularRecords: 0,
    modalFieldCount: 1,
    blankRecordsIgnored: 0,
    quoteObserved: false,
    escapeObserved: false,
    mixedQuoteChars: false,
    unclosedQuote: false,
    invalidClosingQuote: false,
    headerSignals: {
      headerLikeColumns: 0,
      dataLikeColumns: 0,
      neutralColumns: 0,
      comparedRows: 0,
    },
  });
  assertCommonInvariants(result);
});

test('E07 adapters accept every valid DetectionResult including ambiguous results', () => {
  const results = VECTORS.map((vector) => ({ vector, result: detectDialect(vector.input) }));
  for (const { result } of results) {
    const snapshot = structuredClone(result);
    deepFreeze(result);
    const csvParse = toCsvParseOptions(result);
    const papa = toPapaparseConfig(result);
    assert.equal(Object.getPrototypeOf(csvParse), Object.prototype);
    assert.equal(Object.getPrototypeOf(papa), Object.prototype);
    assert.deepEqual(result, snapshot);
    assert.ok(Object.keys(csvParse).length >= 5);
    assert.ok(Object.keys(papa).length >= 4);
  }

  const d09 = detectDialect(VECTORS.find((vector) => vector.id === 'D09')!.input);
  assert.deepEqual(toCsvParseOptions(d09), {
    bom: false,
    delimiter: ',',
    quote: '"',
    escape: '"',
    record_delimiter: '\n',
    columns: false,
  });
  assert.deepEqual(toPapaparseConfig(d09), {
    delimiter: ',',
    newline: '\n',
    quoteChar: '"',
    escapeChar: '"',
    header: false,
  });

  for (const id of ['D13', 'D21', 'D22'] as const) {
    const vector = VECTORS.find((entry) => entry.id === id)!;
    const result = detectDialect(vector.input);
    const expected = ADAPTER_EXPECTATIONS[id];
    assert.deepEqual(toCsvParseOptions(result), expected.csvParse);
    assert.deepEqual(toPapaparseConfig(result), expected.papa);
  }
});

test('E08 adapters reject malformed arguments with TypeError, not CsvDialectError', () => {
  const validDialect = detectDialect('a,b\n1,2').dialect;
  const malformed: Array<{ label: string; arg: unknown }> = [
    { label: 'null', arg: null },
    { label: 'undefined', arg: undefined },
    { label: 'empty object', arg: {} },
    { label: 'null dialect', arg: { dialect: null } },
    { label: 'header maybe', arg: { dialect: { ...validDialect, header: 'maybe' } } },
    { label: 'delimiter colon', arg: { dialect: { ...validDialect, delimiter: ':' } } },
    { label: 'escape none', arg: { dialect: { ...validDialect, escape: 'none' } } },
    { label: 'bom string', arg: { dialect: { ...validDialect, bom: 'yes' } } },
    { label: 'quote backtick', arg: { dialect: { ...validDialect, quote: '`' } } },
    { label: 'lineEnding windows', arg: { dialect: { ...validDialect, lineEnding: 'windows' } } },
  ];

  for (const adapter of [toCsvParseOptions, toPapaparseConfig]) {
    for (const { label, arg } of malformed) {
      const before = arg !== null && typeof arg === 'object' ? structuredClone(arg) : arg;
      const error = captureError(() => (adapter as unknown as (value: unknown) => unknown)(arg));
      assert.ok(error instanceof TypeError, `${adapter.name} ${label}: expected TypeError`);
      assert.equal(error instanceof CsvDialectError, false);
      assert.ok(error.message.length > 0);
      assert.notEqual(error.name, 'CsvDialectError');
      if (before !== null && typeof before === 'object') {
        assert.deepEqual(arg, before);
      }
    }
  }
});
