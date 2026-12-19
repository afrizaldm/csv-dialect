import {
  detectDialect,
  toCsvParseOptions,
  toPapaparseConfig,
} from '../dist/index.js';

const cases = [
  {
    title: 'Normal: semicolon CSV with comma decimals and a header',
    input: 'product;price;stock\nbread;1,50;12\nmilk;2,75;8\ncoffee;3,25;5',
  },
  {
    title: 'Tricky: headerless decimal-comma grid (ambiguous)',
    input: '1,23;4,56\n7,89;1,01',
  },
];

function formatCue(cue) {
  return `${cue.code} (${cue.severity})`;
}

function formatCandidate(candidate) {
  return `${JSON.stringify(candidate.delimiter)} score=${candidate.score} modal=${candidate.modalFieldCount} records=${candidate.matchingRecords}/${candidate.records}`;
}

for (const entry of cases) {
  const result = detectDialect(entry.input);
  console.log(`=== ${entry.title} ===`);
  console.log(`dialect: ${JSON.stringify(result.dialect)}`);
  console.log(`confidence: ${result.confidence} (${result.band}), ambiguous: ${result.ambiguous}`);
  console.log(`cues: ${result.cues.length === 0 ? 'none' : result.cues.map(formatCue).join(', ')}`);
  console.log(
    `candidates: ${result.candidates.length === 0 ? 'none' : result.candidates.map(formatCandidate).join('; ')}`,
  );
  console.log(`csv-parse options: ${JSON.stringify(toCsvParseOptions(result))}`);
  console.log(`papaparse config: ${JSON.stringify(toPapaparseConfig(result))}`);
  console.log('');
}
