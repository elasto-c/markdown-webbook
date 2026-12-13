# Development and Verification

## Prerequisites and Node.js versions

There are two different Node.js requirements:

- **Standalone build:** `build.js` uses Node.js built-ins only and documents a minimum of Node.js 16. No npm packages are needed to run `node build.js` directly.
- **Repository verification workflow:** the root `package.json` engine range is `^22.22.2 || ^24.15.0 || >=26.0.0`, matching jsdom 30.1.0's declared minimum. The locked undici 8.14.1 package additionally requires Node.js 22.19.0 or newer. The harness checks the supported range before loading jsdom, and GitHub Actions uses the supported Node.js 24 line.

These constraints are not requirements of the distributed browser application or the dependency-free build. They come from the selected development/test dependency versions. Lowering only the root `engines` field would hide npm's warning without making those dependencies supported on an older runtime. Supporting an older Node line would require intentionally selecting an older jsdom/dependency stack and running the complete suite against it.

The root package is the one supported npm development workflow. It owns the build and verification scripts and the `jsdom` development dependency. There is no separate tools package manifest.

## Setup

From the repository root:

```bash
npm ci
```

`npm ci` installs the exact dependency graph captured in `package-lock.json` and fails if the manifest and lockfile disagree. It is not required for building or using the standalone application.

## Build

```bash
node build.js
```

The default output is:

```text
dist/markdown_webbook.html
```

To write the artifact to another path:

```bash
node build.js --out PATH
```

The build is dependency-free and does not use a bundler, transpiler or runtime module loader.

## Build manifest and source order

`build.js` contains two explicit manifests:

- `INLINE_MANIFEST` defines the five script blocks, one style block and embedded default-document payload in `src/index.html`.
- `APP_MODULES` defines the ordered application source fragments that are concatenated into the single application script.

The list is intentionally explicit. Do not replace it with filesystem enumeration or implicit alphabetical ordering. When a module is added, renamed or removed, update the manifest and `docs/ARCHITECTURE.md`. Keep the runtime scope opener first and `app/entry.js` last.

## Inline-script containment contract

Before JavaScript is inserted into an HTML script block, the build escapes two sequences:

| Source sequence | Embedded form | Purpose |
|---|---|---|
| `</script` | `<\/script` | Prevents the HTML parser from closing the containing script element early. |
| `<!--` | `<\!--` | Avoids entering the script-data-escaped parser state. |

The JavaScript engine interprets these escaped forms without changing the program's runtime behaviour. The default Markdown document is checked separately and the build fails if it contains either dangerous sequence.

The build also verifies that source files exist and are non-empty; manifest paths and inline tokens are unique; each shell token occurs exactly once; no inline tokens remain; the expected script/style block counts are intact; the IIFE begins and ends in the correct source files; the monolithic `src/js/app.js` is absent; the app test interface remains in the artifact; package and runtime versions match; and no external script or stylesheet requests have been introduced. A SHA-256 digest is printed after a successful build.

## Reproducibility

After changing source files:

```bash
node build.js
node build.js
```

The two outputs must be byte-identical. The committed `dist/markdown_webbook.html` must match the source build. CI rebuilds the artifact and checks that `dist/` has no diff; commit the regenerated artifact with the source changes.

## Automated verification

Run the root verification script:

```bash
npm run verify
```

The harness is `tools/verify_refactor.js`. It executes the built standalone HTML under jsdom using the real vendored `marked`, real DOMPurify and the assembled application. It exercises Markdown parsing, sanitisation, application integration, preferences, persistence, navigation, search, command palette, imports, clipboard handling, media stripping, exports, publication, lightbox interaction and security/containment guarantees. v1.8.8 adds focused assertions for CommonMark code-context protection, reference and balanced image destinations, operation commit ownership, session-only preference fallback, and non-destructive Find cleanup.

The supplied v1.8.7 baseline recorded 182 jsdom checks. The refactored result should be reported using the actual output of `npm run verify`; do not remove or weaken assertions to preserve a historical count.

## Optional browser smoke test

Where Playwright and Chromium are available:

```bash
python -m pip install playwright
python -m playwright install chromium
python tools/smoke_v187.py
```

The v1.8.7 baseline smoke script remains `tools/smoke_v187.py`. The v1.8.8 targeted script is `tools/smoke_v188.py`; it covers media request suppression and pass-through, import cancellation/size handling, persistence denial and non-destructive Find interactions. Historical `smoke_v171.py` through `smoke_v187.py` scripts are retained as baseline tooling.

Report separately whether this optional browser suite was run, passed, or could not run because Python Playwright or its Chromium browser was unavailable.

## CI workflow

`.github/workflows/ci.yml` performs the repository's automated workflow:

1. Check out the repository.
2. Set up Node.js 24.
3. Install the root npm dependencies.
4. Build the standalone artifact.
5. Verify the committed `dist/` artifact matches the source build.
6. Run `npm run verify`.
7. Upload `dist/markdown_webbook.html` as a workflow artifact.

The CI workflow does not run the optional Playwright smoke test.

## Package and version conventions

- `package.json` is version `1.8.9`.
- `src/js/app/index.js` defines runtime `APP_VERSION` as `1.8.9`.
- `build.js` checks package/runtime version agreement.
- The root package owns `build` and `verify` scripts; there is no `npm test` script.
- `package-lock.json` is the root npm lockfile.
- Do not add dependencies for source concatenation or browser runtime functionality.

## v1.8.8 intake and source-transform checks

The v1.8.8 hard intake ceiling is **10 MiB of source bytes**. Local `File.size` is checked before reading, local streams and URL response streams count bytes as they are consumed, and clipboard/drop text is checked as UTF-8 after the browser or drag event has supplied the string. URL requests have a 30-second timeout. The timeout and size policy are intentionally separate from the existing large-document loading-feedback threshold.

Run the focused CommonMark source-transformation fixtures:

```bash
node tools/verify_v188_source.js
```

The fixture file is `tools/fixtures/v188-source-processing.json`; 27 assertions compare exact transformed input/output, including preservation of code examples and reference definitions across LF, CRLF and standalone CR line endings. The script and fixture retain their v1.8.8 names because that is when this regression corpus was introduced; its current output label explicitly identifies it as part of the v1.8.9 regression suite.

A small repeatable CPU benchmark is also included:

```bash
node tools/benchmark_v188.js
```

On the implementation environment (Node.js 22.16.0), the measured median times were:

| Source bytes | Scanner mask/unmask | Media-strip pass | `marked.parse` |
|---:|---:|---:|---:|
| 102,400 | 7.2 ms | 12.7 ms | 12.4 ms |
| 512,000 | 24.5 ms | 50.8 ms | 42.7 ms |
| 1,048,576 | 56.8 ms | 94.3 ms | 87.3 ms |
| 5,242,880 | 257.6 ms | 511.3 ms | 485.4 ms |
| 10,485,760 | 453.0 ms | 877.0 ms | 1,006.2 ms |

These are three-run medians after one warmup, using a mixed Markdown corpus with Unicode prose, headings, a table, inline/reference links, inline and fenced code, and media syntax. They measure Node CPU time for the named stages only; they exclude sanitisation, enhancement, DOM construction, browser memory and main-thread scheduling. They provide an implementation-environment reference for the source stages at the selected ceiling. At exactly 10 MiB, scanner, media-strip and Markdown-parse stages together take about 2.34 seconds in this Node run; DOMPurify, enhancement, insertion and browser memory are additional costs. The measurements do not prove that 10 MiB is responsive on every target device, so the ceiling should be revisited if real-device profiling indicates unacceptable delays.

The v1.8.8 browser-targeted smoke script is:

```bash
python tools/smoke_v188.py
```

It first attempts to open the committed artifact through `file://`. If browser policy blocks that navigation, it falls back to loading the exact artifact HTML through Playwright `set_content` with an in-memory `localStorage` adapter. Media and URL-import network behaviour is stubbed/controlled by the harness. A fallback run exercises the built application in Chromium but does not certify direct `file://` operation. A successful run requires Playwright and its Chromium executable to be installed; a missing browser is an unavailable test, not a pass.

For browser-side Find measurements on documents with many short text nodes and nested inline formatting, run:

```bash
python tools/benchmark_v188_browser.py
```

A Chromium 144 run on the implementation environment (headless Linux) measured the median of the middle two of four repeated `MDWebbook.find.run("needle")` calls after rendering each document:

| Source bytes | Median Find query + prior-mark cleanup | Matches (2,000 cap) | Find marks remaining after close |
|---:|---:|---:|---:|
| 102,410 | 18.55 ms | 2,000 | 0 |
| 512,050 | 15.15 ms | 2,000 | 0 |
| 1,048,600 | 16.35 ms | 2,000 | 0 |

The input repeats paragraphs containing bold and linked text, producing many separate text nodes. These measurements include the current DOM scan, cleanup of the previous query's marks and insertion of the next query's marks; document parsing/rendering is not included. The existing 2,000-match limit is reached at each size. The environment blocks `file://` navigation with a managed Chromium policy, so these results use the exact distribution HTML loaded through Playwright `set_content` with an in-memory `localStorage` adapter. They are useful for relative regression checks, not a substitute for performance testing from a normal browser profile or on lower-powered devices.

### v1.8.8 implementation validation note

In the latest implementation-environment run, `node tools/verify_v188_source.js` passed all 27 exact source-transformation fixtures. The targeted Chromium 144 smoke run passed 25 checks with no failures and one skipped condition: the managed browser policy rejected direct `file://` navigation (`ERR_BLOCKED_BY_ADMINISTRATOR`), so the same built artifact was exercised through Playwright `set_content` with in-memory storage. That fallback is not evidence that direct `file://` works in this managed browser profile.

The second GitHub Actions log reported 181 passes and 11 failures in the 192-check jsdom harness. Inspection showed that the failed-persistence test left an unsaved source in the shared jsdom application; later import and reader tests then encountered the intentional unsaved-document confirmation guard, while the harness did not provide a confirm response. The fixture now restores and verifies a durable `mdwb:current` document in `finally`, and a dedicated asynchronous test covers declining and retrying a URL import. That adds one regression case beyond the 192 checks recorded in the supplied run, so the next full-suite run will report 193 checks. The source-save warning also cannot be overwritten by the normal open-success toast. The full jsdom suite could not be rerun in the implementation environment: Node.js 22.16.0 is below jsdom 30.1.0's declared engine range, and network restrictions prevented installing compatible dependencies. The harness engine guard remains unchanged. Run `npm ci` and `npm run verify` under Node.js 24 (as CI does) for full-suite confirmation; the locally blocked command is not a passing result.

The U3 failed-storage regression deliberately leaves a current-session-only document while exercising the unsaved-document confirmation guard. Its `finally` cleanup restores the storage method and commits a known durable fixture, verifying both the live source and `mdwb:current` payload before later tests proceed. This prevents URL, clipboard, deferred-load and Find tests from inheriting an unsaved state or depending on jsdom's unimplemented native confirmation behaviour. A separate URL recovery regression explicitly tests both declining and accepting replacement of an unsaved document.


## v1.8.9 reader-interaction checks

The v1.8.9 refinement adds an empty-state clipboard/URL entry point, keyboard and assistive-technology affordances for wide tables, an explicit Find truncation state, and differentiated toast lifetimes. The existing v1.8.8 URL cancellation/timeout/import-ownership implementation is retained and its visible Cancel, Escape, close and retry interactions are checked by the v1.8.9 browser smoke suite. The matching Find benchmark is `tools/benchmark_v189_browser.py`; it measures the built v1.8.9 artifact at the same 100 KB, 500 KB and 1 MB sizes as the v1.8.8 baseline benchmark.

Run the release-specific jsdom regressions with the root verification command (`npm run verify`); it includes `tools/verify_v189_ui.js` after the preserved v1.8.8 source and application suites. For actual browser interactions, run:

```bash
python tools/smoke_v189.py
python tools/benchmark_v189_browser.py
```

The browser suite uses the exact `dist/markdown_webbook.html` artifact. It attempts direct `file://` navigation first and reports a managed-browser fallback separately when local-file navigation is blocked. The fallback must not be reported as proof of direct `file://` compatibility. It checks the empty-state entry actions, URL cancellation and retry state, overflow affordances and keyboard scrolling, Find truncation at the 2,000-match boundary, and context-sensitive toast dismissal/announcement state, in addition to the existing U1–U5 scenarios.
