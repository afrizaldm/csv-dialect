# ADR 0002: Bun and TypeScript support for csv-dialect 0.1.0

- Status: Accepted
- Date: 16 Dec 2026
- Public release addendum: 19 Dec 2026 (see the addendum at the end, which supersedes the earlier private/no-repository/no-publish constraints)
- Unchanged detection contract: [ADR 0001](0001-detection-contract.md) and [docs/api.md](../api.md) sections 1-6

## Context

TypeScript is the source language, and the build emits `dist/*.js` plus `dist/*.d.ts`; package `exports["."].types` and top-level `types` expose those declarations. The package is ESM-only, has zero runtime dependencies, and targets Node.js `>=20`.

Bun and TypeScript are supported alongside Node.js. This ADR makes those targets explicit and testable: it adds a Bun runtime baseline, repeatable Bun test and demo scripts, and a TypeScript consumer compile check through the public package entry, without changing the detector contract, public API, 20 fixtures, 96-test suite, version `0.1.0`, or zero runtime dependencies.

## Decision

### Runtime matrix and package shape

- **Support matrix:** Node.js `>=20` and Bun `>=1.4.5` are the declared baselines. README records the exact verified versions: Node `v26.15.0`, npm `11.21.3`, Bun `1.4.5`, and pinned TypeScript `5.9.3`. Other Node 20+ or Bun versions are not claimed as verified.
- **Package metadata:** `package.json` declares `"bun": ">=1.4.5"` beside `"node": ">=20"` in `engines`. Version `0.1.0`, `"type": "module"`, `"private": true`, `"license": "MIT"` with root `LICENSE`, `"files": ["dist"]`, `"sideEffects": false`, zero runtime `dependencies`, no publish script, and no repository URL stay in place.
- **Entry points:** `exports["."] = { "types": "./dist/index.d.ts", "import": "./dist/index.js" }` and top-level `"types": "./dist/index.d.ts"` stay intact. The package is ESM-only, with no CJS build and no `require` condition. Bun and TypeScript consumers use named ESM imports. No browser, Deno, edge-runtime, or other runtime claims are made.
- **Runtime portability:** shipped `src/` and `dist/` code uses only standard ECMAScript and relative module imports. It does not use `node:*` imports, Bun-specific globals or APIs, filesystem, network, logging, or parser imports at runtime.
- **Self-contained declarations:** public `.d.ts` files do not reference `node:*` types, Bun globals, `@types/node`, `@types/bun`, or `bun-types`. Consumers need no extra type package to use the library's public types.
- **No public API or behavior change:** exports, error codes, result fields, detection rules, confidence, header, cues, adapter keys and values, and vectors remain exactly as specified in [docs/api.md](../api.md) sections 1-6.

### TypeScript support

- The existing `tsc -p tsconfig.build.json` build emits `dist/*.d.ts` with `declaration: true`. Both `exports["."].types` and top-level `types` point to `./dist/index.d.ts`; the package does not ship `src/` or TypeScript source for consumers.
- A committed TypeScript consumer imports only the public package specifier `csv-dialect`, resolved through package `exports` and `types`, never from `src/` or internal `dist/*` paths. It compiles with strict settings and no `any`, `@ts-ignore`, or `skipLibCheck` workarounds under both configurations using pinned TypeScript `5.9.3`:
  - **NodeNext:** `module: "NodeNext"`, `moduleResolution: "NodeNext"`.
  - **Bundler:** `module: "ESNext"`, `moduleResolution: "Bundler"`.
- Both configurations use `strict: true`, `noEmit: true`, `skipLibCheck: false`, and `types: []` so compilation proves the shipped declarations are self-contained. A consumer that calls `console` may include `"DOM"` in `lib` (for example `["ES2022", "DOM"]`) for that host global only; no Node or Bun ambient types are installed for this check.
- The consumer uses the public runtime and type surface without `any`: `detectDialect`, `toCsvParseOptions`, `toPapaparseConfig`, `CsvDialectError` (including `instanceof` narrowing and `error.code`), `DetectionResult`, `CsvParseOptions`, `PapaparseConfig`, and supporting public types needed to type returned values.
- The consumer file also runs directly with Bun, imports the built package through its public entry, exercises detection and both adapters, prints the documented result or an equivalent deterministic check, and exits 0. This proves Bun executes TypeScript consumer code against package exports without an extra type or runtime package.

### Package scripts

Three committed scripts in `package.json` build `dist` first using the existing TypeScript build configuration, work when invoked as `npm run <name>` or `bun run <name>` after `npm ci`, and exit 0 on success. Existing `typecheck`, `build`, `test`, and `demo` behavior stays intact.

- **`test:bun`:** build `dist`, then run `bun test`. The full suite runs under Bun: the same six test files, 96 passed and 0 failed, including the real-parser tests with pinned `csv-parse@7.0.3` and `papaparse@5.7.2`, and stdout includes the exact line `committed fixture suite: 20/20 matched expected dialect/flags`. Node `npm test` also reports 96 passed and 0 failed.
- **`demo:bun`:** build `dist`, then run `bun demo/quickstart.mjs`. It exits 0 and its stdout is identical line for line to the Node `npm run demo` output and the README demo output block.
- **`test:types`:** build `dist`, run `tsc` against both TypeScript consumer configurations above, then run the TypeScript consumer with Bun. Both `tsc` invocations and the Bun run exit 0.

Consumer fixtures and configs live under `test/types/`, excluded from the root `tsconfig.json`, so `npm run typecheck` works on a clean clone before `dist` exists. Consumer fixtures are not named with test-runner patterns such as `*.test.ts` or `*.spec.ts`, so `bun test` discovers only the six test files and 96 tests. No additional runtime or development dependencies are needed; checks use pinned `typescript@5.9.3` and do not add `@types/bun` or `bun-types`.

Package metadata tests require `engines.bun` and the three new scripts. The Node and Bun suites both stay at 96 tests.

### README and TypeScript documentation

- README includes an English `Runtime and TypeScript support` section near the top with a support matrix stating the declared baseline, the exact version verified, and the evidence command for each surface: Node.js `>=20`, Bun `>=1.4.5`, and TypeScript `5.9.3`. It states that Node verification ran on the recorded Node/npm versions and Bun verification on the recorded Bun version; it does not imply all Node 20+ or all Bun versions were exercised.
- README documents the commands for the new paths (`npm run test:bun` or `bun run test:bun`, `npm run demo:bun`, `npm run test:types`) alongside existing Node commands, with expected 96 passed / 0 failed and the exact fixture-suite line where output is quoted. Node `npm test` remains documented with 96 tests.
- README includes a TypeScript usage example importing from `'csv-dialect'`, covering `detectDialect`, `CsvDialectError` with `instanceof`, typed `DetectionResult`, and both adapters with typed results. No `any` is used. It mentions the NodeNext and Bundler type resolution checks and that no separate type package is required by consumers.
- Limits are stated plainly: ESM imports only, no CJS build or `require` condition, no browser/Deno/edge support claim, Bun support is verified on the recorded version, and no general parser-compatibility or accuracy percentage claim is added. The docs list links [ADR 0002](0002-runtime-and-typescript-support.md).

## Verification and boundaries

- **Clean-copy verification:** from a fresh copy after `npm ci`, run Node typecheck, build, tests, and demo; run `test:bun`, `demo:bun`, and `test:types`; inspect `npm pack` output to confirm the tarball contains only package metadata, README, LICENSE, and built dist JS/declarations, with zero runtime dependencies and both Node and Bun engine entries.
- **Test and parser honesty:** Node and Bun both execute the same six test files and 96 tests, including the pinned real-parser tests and their limitation findings. No fixture is added or changed, no skip/relax/repair option is introduced, and Bun support does not widen parser version or fixture accuracy claims.
- **Out of scope:** CJS output, browser/Deno/edge targets, a new public API, detector or confidence or parser behavior changes, additional fixtures, a version bump, removing `"private": true`, re-licensing away from MIT, or adding a remote repository, push, or publish workflow.
- **Risks:** Bun's built-in runner currently supports the `node:test`/`node:assert` style used by the suite; evidence is pinned to Bun `1.4.5`, so rerun before claiming another Bun version. `engines.bun` declares the tested baseline but npm does not enforce Bun engines, so README and verification records remain the evidence of support. TypeScript declaration drift is caught because `test:types` builds `dist` first and compiles with `skipLibCheck: false`.

## Alternatives considered

- **Only document that the package already works on Bun and TypeScript.** Rejected: explicit support needs committed scripts, consumer compile checks, and recorded versions or it remains an unverified claim.
- **Add a CJS build or dual ESM/CJS exports for Bun/TypeScript consumers.** Rejected: the 0.1.0 contract is ESM-only, and Bun plus TypeScript consumers need only the existing ESM entry and declarations.
- **Require a Bun-only source or runtime dependency.** Rejected: the shipped runtime has zero dependencies and uses only standard ECMAScript; Bun support is proven by running the same built JS and test suite under Bun.
- **Add `@types/bun` or a separate Bun type shim.** Rejected: the consumer example and tests use standard TypeScript and ESM package exports, and public declarations stay free of Node/Bun ambient types.

## Addendum: public 0.1.0 release (19 Dec 2026)

On 19 Dec 2026 Afrizal decided to release `csv-dialect` 0.1.0 publicly on npm under MIT. This addendum supersedes the earlier decision's release-scope constraints while keeping the original reasoning above as history:

- `package.json` no longer sets `"private": true`. It adds `author`, `keywords`, `homepage`, `bugs`, `repository` (`{ "type": "git", "url": "git+https://github.com/afrizaldm/csv-dialect.git" }`), `publishConfig.access: "public"`, `prepack: "npm run build"`, and `prepublishOnly: "npm run typecheck && npm test"`.
- The earlier out-of-scope items barring removal of `"private": true` and adding a repository are replaced for this public release. `npm pack` is no longer limited to local inspection; publishing the verified package from this repository to npm is in scope. This addendum records the changed release scope and does not claim that a repository push or npm publish has already happened.
- The declared Bun baseline stays `>=1.4.5`, and the runtime verification was rerun on 19 Dec 2026 with Bun 1.5.0: `npm run test:bun` passed 96 tests with 0 failures and printed `committed fixture suite: 20/20 matched expected dialect/flags`; `npm run demo:bun` exited 0 with output matching the README demo block; `npm run test:types` exited 0. README and `docs/api.md` record Bun 1.5.0 and Node `v26.15.1` with npm `11.21.3` as the verified versions. The original 16 Dec 2026 record of Bun 1.4.5 remains as historical evidence, and no other Bun or Node version is claimed.
- No detector contract, public API, adapter behavior, fixture count, test count, version bump beyond the first public `0.1.0`, or MIT-license change is part of this addendum.
