import {
  CsvDialectError,
  detectDialect,
  toCsvParseOptions,
  toPapaparseConfig,
  type CsvParseOptions,
  type DetectionResult,
  type PapaparseConfig,
} from 'csv-dialect';

function detect(sample: string): DetectionResult {
  try {
    return detectDialect(sample);
  } catch (error: unknown) {
    if (error instanceof CsvDialectError) {
      throw new Error(`detectDialect failed with ${error.code}: ${error.message}`);
    }
    throw error;
  }
}

const sample = 'product;price;stock\nbread;1,50;12\nmilk;2,75;8\ncoffee;3,25;5';
const result: DetectionResult = detect(sample);
const csvParseOptions: CsvParseOptions = toCsvParseOptions(result);
const papaparseConfig: PapaparseConfig = toPapaparseConfig(result);

let emptyInputErrorCode: string = 'none';
try {
  detectDialect('');
} catch (error: unknown) {
  if (error instanceof CsvDialectError) {
    emptyInputErrorCode = error.code;
  } else {
    throw error;
  }
}

const output = {
  dialect: result.dialect,
  confidence: result.confidence,
  band: result.band,
  ambiguous: result.ambiguous,
  csvParseOptions,
  papaparseConfig,
  emptyInputErrorCode,
};

console.log(JSON.stringify(output, null, 2));

if (
  result.dialect.delimiter !== ';' ||
  result.dialect.escape !== 'double' ||
  result.confidence !== 0.99 ||
  result.band !== 'high' ||
  result.ambiguous !== false ||
  csvParseOptions.delimiter !== ';' ||
  csvParseOptions.escape !== '"' ||
  papaparseConfig.delimiter !== ';' ||
  papaparseConfig.escapeChar !== '"' ||
  emptyInputErrorCode !== 'ERR_EMPTY_INPUT'
) {
  throw new Error('unexpected csv-dialect consumer result');
}
