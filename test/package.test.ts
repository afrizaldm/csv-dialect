import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CsvDialectError,
  detectDialect,
  toCsvParseOptions,
  toPapaparseConfig,
} from '../src/index.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, '..');

interface PackageJson {
  name: string;
  version: string;
  private?: boolean;
  license: string;
  author: string;
  keywords: string[];
  homepage: string;
  bugs: string;
  repository: { type: string; url: string };
  publishConfig: { access: string };
  type: string;
  engines: { node: string; bun: string };
  exports: Record<string, { types?: string; import?: string }>;
  types: string;
  files: string[];
  sideEffects: boolean;
  scripts: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies: Record<string, string>;
}

const packageText = readFileSync(join(repoRoot, 'package.json'), 'utf8');
const pkg = JSON.parse(packageText) as PackageJson;

test('package metadata is MIT-licensed, public, ESM, Node 20+, zero runtime deps, and npm-ready', () => {
  assert.equal(pkg.name, 'csv-dialect');
  assert.equal(pkg.version, '0.1.1');
  assert.equal(Object.hasOwn(pkg, 'private'), false);
  assert.equal(pkg.private, undefined);
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.author, 'Afrizal Mahendra');
  assert.deepEqual(pkg.keywords, [
    'csv',
    'csv-parser',
    'dialect',
    'delimiter',
    'parser',
    'typescript',
    'csv-parse',
    'papaparse',
    'detection',
  ]);
  assert.equal(pkg.homepage, 'https://github.com/afrizaldm/csv-dialect#readme');
  assert.equal(pkg.bugs, 'https://github.com/afrizaldm/csv-dialect/issues');
  assert.deepEqual(pkg.repository, {
    type: 'git',
    url: 'git+https://github.com/afrizaldm/csv-dialect.git',
  });
  assert.deepEqual(pkg.publishConfig, { access: 'public' });
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.engines.node, '>=20');
  assert.equal(pkg.engines.bun, '>=1.4.5');
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.sideEffects, false);
  assert.equal(pkg.scripts.publish, undefined);
  assert.deepEqual(pkg.files, ['dist']);
  assert.equal(pkg.exports['.'].types, './dist/index.d.ts');
  assert.equal(pkg.exports['.'].import, './dist/index.js');
  assert.equal(pkg.types, './dist/index.d.ts');

  for (const script of ['typecheck', 'build', 'prepack', 'prepublishOnly', 'test', 'demo', 'test:bun', 'demo:bun', 'test:types']) {
    assert.equal(typeof pkg.scripts[script], 'string');
    assert.ok(pkg.scripts[script].length > 0);
  }
  assert.equal(pkg.scripts.prepack, 'npm run build');
  assert.equal(pkg.scripts.prepublishOnly, 'npm run typecheck && npm test');
  assert.match(pkg.scripts.test, /tsx --test/);
  assert.match(pkg.scripts.demo, /node demo\/quickstart\.mjs/);
  assert.match(pkg.scripts['test:bun'], /^npm run build && bun test$/);
  assert.match(pkg.scripts['demo:bun'], /^npm run build && bun demo\/quickstart\.mjs$/);
  assert.match(
    pkg.scripts['test:types'],
    /^npm run build && tsc -p test\/types\/tsconfig\.nodenext\.json && tsc -p test\/types\/tsconfig\.bundler\.json && bun test\/types\/consumer\.ts$/,
  );

  const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8');
  assert.match(readme, /^## Runtime and TypeScript support$/m);
  assert.match(readme, /^## Why choose csv-dialect\?$/m);
  assert.ok(readme.includes('(https://github.com/afrizaldm/csv-dialect/blob/main/docs/adr/0002-runtime-and-typescript-support.md)'));
  assert.ok(readme.includes('committed fixture suite: 20/20 matched expected dialect/flags'));
  assert.ok(readme.includes('npm install csv-dialect'));
  assert.ok(readme.includes('https://www.npmjs.com/package/csv-dialect'));
  assert.ok(readme.includes('https://github.com/afrizaldm/csv-dialect/actions/workflows/ci.yml/badge.svg'));
  assert.ok(readme.includes('(https://github.com/afrizaldm/csv-dialect/blob/main/CHANGELOG.md)'));
  assert.ok(readme.includes('(https://github.com/afrizaldm/csv-dialect/blob/main/docs/api.md)'));
  assert.ok(readme.includes('(https://github.com/afrizaldm/csv-dialect/blob/main/docs/adr/0001-detection-contract.md)'));
  assert.equal(/\]\((?:CHANGELOG\.md|docs\/)/.test(readme), false, 'README docs links must be absolute GitHub URLs because docs are not in the tarball');
  for (const expectedText of ['Node.js', '`>=20`', 'Bun', '`>=1.4.5`', 'TypeScript', '5.9.3', 'test:bun', 'demo:bun', 'test:types']) {
    assert.ok(readme.includes(expectedText), `README must mention ${expectedText}`);
  }

  const changelog = readFileSync(join(repoRoot, 'CHANGELOG.md'), 'utf8');
  assert.ok(changelog.includes('## [Unreleased]'));
  assert.ok(changelog.includes('## [0.1.1] - 2026-12-19'));
  assert.ok(changelog.includes('## [0.1.0] - 2026-12-19'));
  assert.ok(changelog.includes('https://github.com/afrizaldm/csv-dialect/compare/v0.1.1...HEAD'));
  assert.ok(changelog.includes('https://github.com/afrizaldm/csv-dialect/releases/tag/v0.1.1'));
  assert.ok(changelog.includes('https://github.com/afrizaldm/csv-dialect/releases/tag/v0.1.0'));

  const consumerText = readFileSync(join(repoRoot, 'test', 'types', 'consumer.ts'), 'utf8');
  assert.match(consumerText, /from 'csv-dialect';/);
  assert.equal(/\bany\b/.test(consumerText), false, 'TypeScript consumer must not use any');
  assert.equal(/@ts-(?:ignore|expect-error|nocheck)/.test(consumerText), false, 'consumer must not use TS suppression comments');
  assert.equal(/(?:\.\.\/src|\.\.\/dist|\.\/dist)/.test(consumerText), false, 'consumer must import only the public package specifier');

  const rootTsconfig = JSON.parse(readFileSync(join(repoRoot, 'tsconfig.json'), 'utf8')) as { exclude?: string[] };
  assert.ok(rootTsconfig.exclude?.includes('test/types'), 'root tsconfig must exclude test/types so typecheck works before dist exists');

  const expectedDev = {
    '@types/node': '20.19.43',
    '@types/papaparse': '5.5.3',
    'csv-parse': '7.0.3',
    papaparse: '5.7.2',
    tsx: '4.23.16',
    typescript: '5.9.3',
  };
  assert.deepEqual(pkg.devDependencies, expectedDev);
  for (const version of Object.values(pkg.devDependencies)) {
    assert.match(version, /^\d+\.\d+\.\d+$/, 'devDependencies must be pinned to exact versions');
  }

  const licensePath = join(repoRoot, 'LICENSE');
  assert.equal(existsSync(licensePath), true, 'MIT LICENSE file must exist in the repository root');
  const licenseText = readFileSync(licensePath, 'utf8').replace(/\r\n/g, '\n');
  assert.match(licenseText, /^MIT License\n\nCopyright \(c\) 2026 Afrizal Mahendra\n/);
  assert.ok(licenseText.includes('Permission is hereby granted, free of charge, to any person obtaining a copy'));
  assert.ok(licenseText.includes('THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR'));
  assert.equal(/\bUNLICENSED\b/.test(licenseText), false);

  const rootEntries = readdirSync(repoRoot).map((name) => name.toLowerCase());
  assert.equal(rootEntries.includes('license'), true, 'root license file must be named LICENSE');

  const gitignore = readFileSync(join(repoRoot, '.gitignore'), 'utf8');
  assert.match(gitignore, /(^|\n)node_modules\//);
  assert.match(gitignore, /(^|\n)dist\//);
});

test('built entry point exposes only the four named runtime exports and declarations', async () => {
  const distEntry = join(repoRoot, 'dist', 'index.js');
  const distTypes = join(repoRoot, 'dist', 'index.d.ts');
  assert.equal(existsSync(distEntry), true, 'dist/index.js must exist (run npm run build)');
  assert.equal(existsSync(distTypes), true, 'dist/index.d.ts must exist (run npm run build)');
  for (const file of ['detector.js', 'adapters.js', 'error.js', 'types.js', 'detector.d.ts', 'adapters.d.ts', 'error.d.ts', 'types.d.ts']) {
    assert.equal(existsSync(join(repoRoot, 'dist', file)), true, `missing dist/${file}`);
  }

  const entry = (await import(pathToFileURL(distEntry).href)) as Record<string, unknown>;
  assert.deepEqual(Object.keys(entry).sort(), [
    'CsvDialectError',
    'detectDialect',
    'toCsvParseOptions',
    'toPapaparseConfig',
  ]);
  assert.equal(Object.hasOwn(entry, 'default'), false, 'package entry must not have a default export');
  assert.equal(typeof entry.detectDialect, 'function');
  assert.equal(typeof entry.toCsvParseOptions, 'function');
  assert.equal(typeof entry.toPapaparseConfig, 'function');
  assert.equal(typeof entry.CsvDialectError, 'function');

  const sample = 'id,name\n1,Alice\n2,Bob';
  const srcResult = detectDialect(sample);
  const distDetect = entry.detectDialect as typeof detectDialect;
  const distCsv = entry.toCsvParseOptions as typeof toCsvParseOptions;
  const distPapa = entry.toPapaparseConfig as typeof toPapaparseConfig;
  const distResult = distDetect(sample);
  assert.deepEqual(distResult, srcResult);
  assert.deepEqual(distCsv(distResult), toCsvParseOptions(srcResult));
  assert.deepEqual(distPapa(distResult), toPapaparseConfig(srcResult));

  const DistError = entry.CsvDialectError as typeof CsvDialectError;
  let thrown: unknown;
  try {
    distDetect('');
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown instanceof DistError);
  assert.equal((thrown as CsvDialectError).code, 'ERR_EMPTY_INPUT');
  assert.equal((thrown as Error).name, 'CsvDialectError');

  const declarations = readFileSync(distTypes, 'utf8');
  for (const name of [
    'detectDialect',
    'toCsvParseOptions',
    'toPapaparseConfig',
    'CsvDialectError',
    'DetectionResult',
    'Dialect',
    'CsvParseOptions',
    'PapaparseConfig',
  ]) {
    assert.ok(declarations.includes(name), `dist/index.d.ts must mention ${name}`);
  }
});

test('runtime source and built output import only relative modules with no parser, fs, network, or logging', () => {
  const srcFiles = readdirSync(join(repoRoot, 'src'))
    .filter((name) => name.endsWith('.ts'))
    .map((name) => join('src', name));
  const distFiles = readdirSync(join(repoRoot, 'dist'))
    .filter((name) => name.endsWith('.js'))
    .map((name) => join('dist', name));
  assert.ok(srcFiles.length >= 4);
  assert.ok(distFiles.length >= 4);

  const staticImportRe = /(?:import|export)\b[^;]*?\bfrom\s+['"]([^'"]+)['"]/g;
  const sideEffectImportRe = /\bimport\s+['"]([^'"]+)['"]/g;
  const dynamicImportRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

  for (const relativeFile of [...srcFiles, ...distFiles]) {
    const content = readFileSync(join(repoRoot, relativeFile), 'utf8');
    const specifiers: string[] = [];
    for (const regex of [staticImportRe, sideEffectImportRe, dynamicImportRe]) {
      regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(content)) !== null) specifiers.push(match[1]);
    }
    for (const specifier of specifiers) {
      assert.ok(
        specifier.startsWith('./') || specifier.startsWith('../'),
        `${relativeFile} imports non-relative module: ${specifier}`,
      );
      assert.equal(/^(csv-parse|papaparse)(\/|$)/.test(specifier), false);
    }
  }

  const forbiddenRuntimeTokens: Array<[string, RegExp]> = [
    ['console call', /\bconsole\s*\./],
    ['fetch call', /\bfetch\s*\(/],
    ['require call', /\brequire\s*\(/],
    ['process access', /\bprocess\s*\./],
    ['XMLHttpRequest', /\bXMLHttpRequest\b/],
    ['WebSocket', /\bWebSocket\b/],
    ['node builtin import', /['"]node:/],
    ['fs import', /from\s+['"](?:node:)?fs['"]/],
    ['http import', /from\s+['"](?:node:)?https?['"]/],
    ['net import', /from\s+['"](?:node:)?net['"]/],
  ];
  for (const relativeFile of distFiles) {
    const content = readFileSync(join(repoRoot, relativeFile), 'utf8');
    for (const [label, regex] of forbiddenRuntimeTokens) {
      assert.equal(regex.test(content), false, `${relativeFile} must not contain ${label}`);
    }
  }
});
