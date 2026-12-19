# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.1] - 2026-12-19

### Added

- "Why choose csv-dialect?" section in the README, explaining the library's differentiators, how it fits alongside `csv-parse` and Papa Parse, how it compares with using a parser alone or hand-written sniffing, and when to choose a different tool.

### Changed

- Updated version references and links in the README, API documentation, fixture manifest description, and package metadata for the 0.1.1 release. Detection behavior and the public API are unchanged.

## [0.1.0] - 2026-12-19

First public release.

### Added

- `detectDialect(input)` for decoded CSV text samples, returning delimiter, quote character, escape style, BOM, line ending, tri-state header hint, bounded confidence score with band and `ambiguous` flag, ranked delimiter candidates, cues, and diagnostics.
- `toCsvParseOptions(detection)` and `toPapaparseConfig(detection)` adapters that map the detected dialect to exact option objects for `csv-parse` and Papa Parse without runtime parser imports.
- Structured `CsvDialectError` with stable `ERR_INVALID_INPUT`, `ERR_EMPTY_INPUT`, and `ERR_TOO_SHORT` codes for unusable caller input; damaged CSV content returns cues instead of throwing.
- ESM runtime with self-contained TypeScript declarations, zero runtime dependencies, and Node.js `>=20` and Bun `>=1.4.5` support.
- Committed fixture suite of 20 synthetic CSV fixtures plus contract vectors D01-D22 and E01-E08, invariant tests, adapter tests, and real-parser tests against pinned `csv-parse@7.0.3` and `papaparse@5.7.2`.
- Binding API specification, detection contract ADR, Bun and TypeScript support ADR, usage documentation, and an offline demo.

### Deliberate limits

- Detection covers comma, semicolon, tab, and pipe delimiters; `"` and `'` quote characters; and doubled-quote or backslash escape styles.
- The header result is a tri-state hint (`present`, `absent`, `uncertain`), not schema truth.
- Confidence is a bounded heuristic score, never a statistical probability or accuracy percentage.
- Input is a decoded string; encoding detection, parsing, validation, repair, type inference, and locale conversion are outside scope.
- Adapters emit only the pinned option keys and add no relax, repair, skip, or dynamic-typing options.

[Unreleased]: https://github.com/afrizaldm/csv-dialect/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/afrizaldm/csv-dialect/releases/tag/v0.1.1
[0.1.0]: https://github.com/afrizaldm/csv-dialect/releases/tag/v0.1.0
