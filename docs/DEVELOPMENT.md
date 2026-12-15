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

## Browser compatibility validation (G1)

Browser testing is a release-quality check, not a substitute for the jsdom suite. Install the pinned Python Playwright package and browser engines:

```bash
python -m pip install -r requirements-browser.txt
python -m playwright install chromium firefox webkit
```

Run the fast Chromium gate against both direct `file://` and local HTTP execution:

```bash
python tools/browser_compat.py --engine chromium --mode both --require-file
```

Run the full cross-engine matrix before a release:

```bash
python tools/browser_compat.py --engine all --mode both --require-file
```

The runner serves the exact `dist/markdown_webbook.html` bytes from a local HTTP server and separately navigates to the actual artifact file URL. It does not substitute `page.set_content()` for either mode. `--require-file` makes a blocked file-origin launch a failure, which is the CI/release setting. For restricted local environments, omit that flag to record a direct-file skip while still running HTTP mode; a skip is not a file-origin pass.

The smoke suite covers startup, Markdown/GFM rendering, headings/TOC, Find, tasks, table overflow accessibility, reader settings, the import-time media policy, URL and local-file imports, current-document and tab-session recovery, settings restoration, startup storage denial, quota failure after startup, standalone/publishable generation, printing, drag/drop, clipboard when permissions are available, lightbox interaction, unexpected network requests and uncaught page errors. A derived no-embedded-source shell is used only to test the `Source.last` recovery branch; the primary test always uses the exact built artifact.

When a managed local environment blocks both direct file navigation and loopback HTTP navigation, `python tools/browser_compat.py --engine chromium --mode memory` can run an in-memory diagnostic over the exact built artifact bytes. It is useful for interaction debugging only: it does not validate `file://`, HTTP origin behaviour, durable localStorage or clipboard permissions, and it is never used by CI or the release workflow. Its capability skips are reported separately.

GitHub Actions runs the Chromium gate on ordinary pushes and pull requests. `.github/workflows/browser-compatibility.yml` provides the full Chromium/Firefox/WebKit matrix for manual invocation and as a required dependency of the tagged-release workflow. Playwright WebKit is not branded Safari; real Safari and Edge require separate manual validation and are not claimed as automated test results. Browser permission limitations are reported as skips only for the affected capability; unavailable browser executables fail the matrix.

The historical `tools/smoke_v187.py`, `tools/smoke_v188.py` and `tools/smoke_v189.py` scripts remain available as version-specific regressions. The current cross-engine gate is `tools/browser_compat.py`.

## CI workflow

`.github/workflows/ci.yml` performs the normal pull-request/push gate:

1. Check out the repository and set up Node.js 24.
2. Install the exact npm graph using `npm ci`.
3. Build the standalone artifact and verify committed `dist/` parity.
4. Run `npm run verify` (the retained v1.8.8 source corpus, jsdom regressions, v1.9.0 checks over the v1.8.9 UI corpus, and source-verified documentation checks).
5. Install the pinned Python Playwright tooling and Chromium.
6. Run `tools/browser_compat.py` in both `file://` and local HTTP modes with direct file execution required.
7. Upload the canonical HTML build as a workflow artifact.

The full browser matrix is provided by `.github/workflows/browser-compatibility.yml` and is required by `.github/workflows/release.yml` before a release is published.

## Package and version conventions

- `package.json` is version `1.9.1`.
- `src/js/app/index.js` defines runtime `APP_VERSION` as `1.9.1`.
- `build.js` checks package/runtime/README version agreement.
- The root package owns `build` and `verify` scripts; there is no `npm test` script.
- `package-lock.json` is the root npm lockfile.
- Do not add dependencies for source concatenation or browser runtime functionality.

## v1.8.8 intake and source-transform checks

The v1.8.8 hard intake ceiling is **10 MiB of source bytes**. Local `File.size` is checked before reading, local streams and URL response streams count bytes as they are consumed, and clipboard/drop text is checked as UTF-8 after the browser or drag event has supplied the string. URL requests have a 30-second timeout. The timeout and size policy are intentionally separate from the existing large-document loading-feedback threshold.

Run the focused CommonMark source-transformation fixtures:

```bash
node tools/verify_v188_source.js
```

The fixture file is `tools/fixtures/v188-source-processing.json`; 27 assertions compare exact transformed input/output, including preservation of code examples and reference definitions across LF, CRLF and standalone CR line endings. The script and fixture retain their v1.8.8 names because that is when this regression corpus was introduced; its current output label explicitly identifies it as v1.9.1 regression coverage while retaining the original v1.8.8 corpus name.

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


## Retained v1.8.9 reader-interaction regression corpus

The original v1.8.9 refinement added an empty-state clipboard/URL entry point, keyboard and assistive-technology affordances for wide tables, an explicit Find truncation state, and differentiated toast lifetimes. The existing v1.8.8 URL cancellation/timeout/import-ownership implementation is retained and its visible Cancel, Escape, close and retry interactions are checked by the v1.8.9 browser smoke suite. The matching Find benchmark is `tools/benchmark_v189_browser.py`; it measures the built v1.8.9 artifact at the same 100 KB, 500 KB and 1 MB sizes as the v1.8.8 baseline benchmark.

Run the release-specific jsdom regressions with the root verification command (`npm run verify`); it includes `tools/verify_v189_ui.js` after the preserved v1.8.8 source and application suites. For actual browser interactions, run:

```bash
python tools/smoke_v189.py
python tools/benchmark_v189_browser.py
```

The historical browser smoke and benchmark scripts remain tied to the v1.8.9 artifact and are retained for comparison. The optional `tools/browser_compat.py` diagnostic uses the current built artifact across Chromium, Firefox and WebKit, with file and HTTP origins reported separately. It is not a mandatory CI or release gate. It checks the empty-state entry actions, URL cancellation and retry state, overflow affordances and keyboard scrolling, Find truncation at the 2,000-match boundary, context-sensitive toast dismissal, the hierarchical TOC (including skipped levels, duplicate labels, generated-ID collisions and H6 ancestor expansion), and the heading-derived print contents lifecycle, in addition to the existing U1–U5 scenarios.


## v1.9.1 navigation and print verification

The root verification command includes `tools/verify_v191_navigation.js`. It exercises the assembled artifact's hierarchical TOC: parent/leaf controls, independent disclosure, active-path expansion, skipped levels, duplicate labels, focus return before collapse, and generated print contents. It dispatches the same `beforeprint`/`afterprint` lifecycle used by the browser print path to verify idempotence, link targets, no-heading behaviour and source preservation.

The print contents use the heading records already collected by `Enhancer.collect()` and stored in `Nav.headings`. `Nav.buildHeadingList()` provides the common hierarchy builder for the interactive TOC and print-only contents. No second Markdown heading parser or PDF dependency is introduced.

The Playwright compatibility tooling remains available for manual diagnosis, but browser compatibility workflows are no longer required CI or release gates in this stage. Missing browser engines or blocked file-origin navigation must still be reported as unavailable/skipped rather than passed.

## Versioned standalone release (G2)

The canonical distribution remains `dist/markdown_webbook.html`. The release package helper copies those exact bytes to a versioned asset and writes a standard SHA-256 sidecar; it does not rebuild or modify the HTML:

```bash
node tools/package_release.js --out ./release-assets --tag v1.9.1
cd release-assets
sha256sum --check markdown-webbook-v1.9.1.html.sha256
```

The resulting files are `markdown-webbook-v1.9.1.html` and `markdown-webbook-v1.9.1.html.sha256`. Checksum verification should be performed from the directory containing both files. The helper validates `package.json`, `package-lock.json`, runtime `APP_VERSION`, the canonical `dist/` artifact and the supplied tag before writing assets.

`.github/workflows/release.yml` runs when the repository owner pushes a version tag. It rebuilds and verifies the source, checks the public Pages demo's embedded runtime version, packages and checksums the exact canonical HTML, publishes the two verified assets to the already-pushed tag after source verification and packaging. Cross-engine browser checks remain available separately as an optional manual diagnostic. The workflow does not create or push a tag. Only its final publishing job has `contents: write`; validation jobs use read-only permissions.

The repository archive does not configure GitHub Pages deployment. Before pushing a release tag, merge the release source to the configured Pages branch, allow the public demo to update, and confirm its runtime version. `tools/check_live_demo.py --expect 1.9.1` performs that check. The release workflow fails rather than claiming demo parity if the deployed demo is stale or unavailable. No remote release is created as part of local development or ZIP packaging.

## Product-claims verification checklist (G4)

Before a release, compare public descriptions with the current source and observable tests:

- **Markdown and formats:** CommonMark/GFM features, frontmatter, raw HTML, footnotes, and local-file extensions.
- **URL import:** HTTP(S) restriction, accepted suffixes, extensionless paths, filename inference, size limit and timeout.
- **Media policy:** actual constructs stripped, relative-path behaviour, default state, storage identity and browser-loaded media when stripping is off.
- **Recovery and storage:** one `mdwb:current` slot, embedded-document startup precedence, `sessionStorage` reading position, local reader settings, per-document preferences and session-only fallback after write failure.
- **Browser/file-origin claims:** automated Chromium/Firefox/WebKit results, direct `file://` versus HTTP, storage/clipboard capability constraints, and separately recorded manual Safari/Edge validation.
- **Export and publication:** what is embedded, what authoring controls are removed, and whether retained document media can still trigger browser requests.
- **Product positioning:** no account/backend/telemetry, single-file distribution, verified demo version, and the current Releases-page/download route.

`npm run verify` invokes `tools/verify_docs.js` for mechanical checks: internal Markdown links, version consistency and selected claims that have drifted before. It does not prove semantic accuracy; a contributor must still compare the claims above to the implementation and run the relevant browser checks.
