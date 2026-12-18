# Development and Verification

## Prerequisites and Node.js versions

There are two different Node.js requirements:

- **Standalone build:** `build.js` uses Node.js built-ins only and documents a minimum of Node.js 16. No npm packages are needed to run `node build.js` directly.
- **Build-time minification (1.9.4):** `build/minifier.js` (Node-only, built-ins only) compacts the shell's structural whitespace, the CSS payload and the boot/app scripts. It is deliberately conservative: JavaScript lines are never joined (every ASI break survives), `/*!` licence banners are kept, original Markdown payloads and the already-minified vendored scripts pass through untouched, every region's transformation must be a fixed point, and every minified script is compiled with `new vm.Script()` before the artifact is written. Both export paths inherit the compact shell through `App.bootHTML`, so no runtime minifier exists. The v1.9.4 suite (`tools/verify_v194_quality.js`) holds preservation fixtures for the lexers, byte-equality for every embedded payload and both exports, and a deterministic double-build check against the committed artifact; output sizes are printed by every build (region bytes, percent saved, artifact total).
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

Run the root verification script after building the canonical artifact:

```bash
node build.js
npm run verify
```

`tools/verify_all.js` runs every required stage in an isolated Node process and aggregates the results without hiding downstream failures:

1. `verify_v188_source.js` — 27 CommonMark-aware source-preprocessing fixtures, including code protection and exact source preservation.
2. `verify_refactor.js` — broad integration/refactor corpus covering parsing, sanitisation, application lifecycle, preferences, imports, clipboard, media policy, exports, publication, media viewer and retained security checks, plus legacy UI assertions updated for v1.9.2/v1.9.3.
3. `verify_v189_ui.js` — retained empty-state, URL cancellation, table overflow, Find result and toast-lifetime regressions.
4. `verify_v191_navigation.js` — hierarchical TOC disclosure, active ancestor, focus and print-outline checks (no contents page; semantic heading DOM, print-state lifecycle, no-heading behaviour).
5. `verify_v192_metadata.js` — readable/editable document properties, compatible metadata persistence, preview-image validation and publishable-head checks.
6. `verify_v193_toolbar.js` — unified toolbar, More routes, File/View/Edit grouping, persisted auto-hide, Find visibility/focus, three-state alignment, physical width presets and publication menu policy.
7. `verify_v194_quality.js` — minifier preservation fixtures (lexer semantics, fixed points, shell regions), embedded-payload and export byte-equality, deterministic double builds, URL-import parser classification and honest message copy, and sticky-header recognition/lifecycle state (geometry-mocked; real pinning is measured by the optional Chromium smoke).
8. `verify_v195_viewer.js` — the Gallery-Mode media viewer (collection navigation, chrome, counter, gesture/zoom model, badge exclusion), the polished-motion primitives, the one contents grid (sheet header and outline body share one horizontal inset on every form factor) and the document favicon round trip.
9. `verify_docs.js` — package/runtime/docs version agreement, product claims, verification orchestration and internal documentation links.

Each jsdom verifier retains the repository's supported Node engine check. The aggregate runner continues through all nine stages even if one fails and returns a non-zero exit status if any required stage failed. Do not remove or weaken assertions to preserve an historical count; report the actual stage totals from the complete run.

## Optional browser compatibility diagnostics

The Playwright compatibility tooling remains available for manual diagnosis and pre-release investigation, but it is **not a mandatory CI or release gate** in this implementation sequence. The automated jsdom/source verification remains the required logic gate. Keep browser results honest: a missing engine or blocked origin is unavailable/skipped, not a pass.

Install the pinned Python Playwright package and browser engines when browser-level diagnosis is needed:

```bash
python -m pip install -r requirements-browser.txt
python -m playwright install chromium firefox webkit
```

Run one engine against direct `file://` and local HTTP execution:

```bash
python tools/browser_compat.py --engine chromium --mode both --require-file
```

Run the full diagnostic matrix:

```bash
python tools/browser_compat.py --engine all --mode both --require-file
```

The runner serves the exact `dist/markdown_webbook.html` bytes from a local HTTP server and separately navigates to the actual artifact file URL. It does not substitute `page.set_content()` for either mode. `--require-file` makes a blocked file-origin launch a failure; omit it in a constrained local environment only when recording a direct-file skip while still running HTTP mode. A skip is not a file-origin pass. The optional `--mode memory` diagnostic exercises the exact artifact in memory, but it does not validate `file://`, HTTP origin behaviour, durable localStorage or clipboard permissions.

The smoke suite covers startup, Markdown/GFM rendering, hierarchical TOC disclosures (the 1.9.4 clean-room drawer: expanded start, collapse-all, the accent-marker active row with `aria-current="location"`, the no-auto-expand dot contract, the static 2px grip, the 1.9.5 form-factor parity (the tablet/phone sheet renders exactly like the desktop drawer), the collection viewer's navigation/chrome/counter, animated dismissals and the favicon round-trip), the print path (the PDF Title metadata), the conditional Share action (visibility from a valid canonical URL, share-sheet invocation and clipboard fallback), Markdown-out metadata parity (download and clipboard), front-matter export and round-trip, Find (including the toolbar auto-hiding with Find open and the docked Find row), tasks, table overflow accessibility, reader settings, import/media behaviour, persistence, export/publication and media-viewer interactions. Browser permission limitations are reported for the affected capability. Playwright WebKit is an engine-level test, not proof of branded Safari; real Safari and Edge require separate manual validation.

The historical `tools/smoke_v187.py`, `tools/smoke_v188.py` and `tools/smoke_v189.py` scripts remain available as version-specific regressions. The current optional cross-engine diagnostic is `tools/browser_compat.py`.

## CI workflow

`.github/workflows/ci.yml` performs the required pull-request/push gate:

1. Check out the repository and set up Node.js 24.
2. Install the exact npm graph using `npm ci`.
3. Build the standalone artifact and verify committed `dist/` parity.
4. Run `npm run verify`, including the retained source/application suites, v1.9.1 navigation/print, v1.9.2 metadata, v1.9.3 toolbar/reading-control regressions and documentation checks.
5. Upload the canonical HTML build as a workflow artifact.

The Playwright Chromium/Firefox/WebKit workflow remains available through manual `workflow_dispatch`, but it is not called by ordinary CI or the tagged-release workflow. This keeps browser tooling available without making browser installation or origin policy a mandatory build/release dependency.

## Package and version conventions

- `package.json` is version `1.9.5`.
- `src/js/app/index.js` defines runtime `APP_VERSION` as `1.9.5`.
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

The fixture file is `tools/fixtures/v188-source-processing.json`; 27 assertions compare exact transformed input/output, including preservation of code examples and reference definitions across LF, CRLF and standalone CR line endings. The script and fixture retain their v1.8.8 names because that is when this regression corpus was introduced; its current output label explicitly identifies it as v1.9.3 regression coverage while retaining the original v1.8.8 corpus name.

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

The historical browser smoke and benchmark scripts remain tied to the v1.8.9 artifact and are retained for comparison. The optional `tools/browser_compat.py` diagnostic uses the current built artifact across Chromium, Firefox and WebKit, with file and HTTP origins reported separately. It is not a mandatory CI or release gate. It checks the empty-state entry actions, URL cancellation and retry state, overflow affordances and keyboard scrolling, Find truncation at the 2,000-match boundary, context-sensitive toast dismissal, the hierarchical TOC (including skipped levels, duplicate labels, generated-ID collisions and H6 ancestor expansion), and the print-outline source (no contents page; semantic heading DOM), in addition to the existing U1–U5 scenarios.


## v1.9.1 navigation and print verification

The root verification command includes `tools/verify_v191_navigation.js`. It exercises the assembled artifact's hierarchical TOC: parent/leaf controls, independent disclosure, active-path expansion, skipped levels, duplicate labels, focus return before collapse, and the print path. It dispatches the same `beforeprint`/`afterprint` lifecycle used by the browser print path to verify the print state's idempotence, the semantic heading DOM as the outline source, no-heading behaviour and source preservation.

No contents page is rendered: the document itself prints, and the browser's print pipeline decides what the saved PDF contains beyond its pages — the app makes no native-bookmark/outline claim. `document.title`, kept in sync with the effective metadata title by `applyDoc`, becomes the PDF's Title metadata in engines that embed it. No second Markdown heading parser or PDF dependency is introduced.

The Playwright compatibility tooling remains available for manual diagnosis, but browser compatibility workflows are no longer required CI or release gates in this stage. Missing browser engines or blocked file-origin navigation must still be reported as unavailable/skipped rather than passed.

The focused v1.9.2 form regression can also be run against the committed standalone build:

```bash
python tools/smoke_v192_forms.py
```

It loads the exact `dist/markdown_webbook.html` bytes through Playwright with an in-memory storage adapter and a controlled URL-import response. It checks the bare URL field and generic form primitives, toast-only feedback during validation, loading and successful import, the metadata-specific field composition, native date inputs, Save/Cancel state transitions and legacy date preservation. Set `CHROMIUM_PATH` when using a system Chromium executable instead of Playwright's installed browser. This focused test is an optional browser smoke test, not a replacement for `npm run verify` or a claim that direct `file://` navigation was exercised.

## v1.9.2 document metadata verification

The root verification command includes `tools/verify_v192_metadata.js`. It exercises the shared modal structure used by URL import and document properties, the generic form-field primitives and bare URL-input variant, semantic URL and native date controls, toast-only feedback, the initial readable metadata state, edit entry, saved field values, one-name-per-line author handling, date and canonical URL validation, compatibility with existing three-key metadata records, explicit-empty title/description semantics, session-only persistence warnings and publication head metadata. Save and Cancel must return to the readable state while leaving the properties modal open; validation failures keep the edit state open. Publication checks parse the generated standalone replica and confirm that absent article descriptions do not inherit the generic shell description, optional values are emitted only when meaningful, data-URL preview images are included only in supported raster formats, and original Markdown remains unchanged.

`src/js/app/ui/modal.js` is the shared modal lifecycle component. It owns the backdrop, close-button and focus-restoration mechanics; metadata and URL import retain their own dialog state and domain-specific close/cancel operations. `.app-modal__head` and `.app-modal__foot` remain visible while `.app-modal__body` is the single scrollable region. Footer actions use equal, full-width columns (or one full-width action when only one is present). Shared `.form-field`, `.form-label` and `.form-control` classes are the default building blocks; the metadata editor adds its own field layout and control variant without owning a separate base input skin. The URL importer uses `.form-control--bare` with zero padding, no border and no fill. Its `.openurl-row` wrapper has no padding but supplies a distinct, theme-aware surface and border, so the field remains visibly separate from the modal while the input itself stays bare. Interactive form feedback is emitted through the global toast only. The URL import button enters its disabled/`aria-busy` state during a request and uses the `.is-loading` state to hide its resting label and reveal the spinner. The spinner rotates unless reduced motion is requested; in that case it remains visible without animation. U09 and U07 verify the static styling and live busy-state transitions.

Preview images are limited to 256 KiB of original JPEG, PNG or WebP data. The file signature is checked independently of its filename extension, and the browser must decode the image within the configured pixel ceiling. The stored base64 representation adds roughly one third to the original file size; a storage quota failure retains the value for the current session and displays the existing persistent storage warning. The metadata editor does not introduce another storage system.

## v1.9.2 legacy harness compatibility

`tools/verify_refactor.js` remains the broad integration suite for the assembled application. Its v1.8/v1.9.0-era checks must exercise the current UI contracts rather than writing into hidden metadata controls or asserting old modal markup. Metadata tests now follow the visible sequence: open the properties dialog in read mode, activate **Edit properties**, change associated form controls, submit, and verify that the dialog remains open in read mode with the saved values. Re-entry and Cancel are also checked so the form is not treated as a one-way editor. The field-structure regression verifies the seven ordered metadata controls, label associations, native `date` and `url` types, the preview-image file contract, and the separation between read and edit presentations.

The URL importer regression verifies its shared `.app-modal` head/body/foot structure, labelled `type=url` control, bare input styling inside the bordered theme-aware row, loading-spinner markup/CSS contract and its current More → File entry point. Successful URL imports are expected to produce the reader's normal `Opened \"…\"` success toast; failed imports remain open and report errors through the toast. The URL loading indicator is now styled: `.is-loading` hides the resting label, reveals the animated spinner, and updates the accessible name; reduced-motion users retain a static visible indicator. U09 and U07 continue to assert both the static CSS contract and actual busy-state transitions.

The legacy media-engine purge check is source-aware. It still rejects the retired remote-image capture, canvas and rewrite machinery and confirms that the former `embedMedia` preference is deleted. It permits only the new, bounded metadata preview-image helpers (`Meta.sniffImage` and `Meta.bytesToBase64`) in `documents/metadata.js`; the import-time `MediaTools` module must remain free of those helpers and image data URLs, and the Markdown URL-scheme sanitizer must continue to reject `data:`. This avoids treating the article preview property as a reintroduction of general-purpose remote media embedding.

The canonical-URL validation regression first clears a deliberately malformed legacy date by dispatching the native date control's `input` event. Assigning `.value` alone does not model a user edit and intentionally does not clear the application's preserved legacy value. The test asserts that the legacy override is removed before it submits a disallowed `javascript:` canonical URL, so the resulting toast proves the canonical validator was reached rather than merely repeating the date error.

`V188-U3` storage-failure regression uses the same Edit → Save flow as a reader. It forces `localStorage.setItem` to fail, confirms that the warning is a failure toast rather than a success claim, verifies the changed metadata through the in-memory `DocPref` fallback, closes and reopens the dialog within the same page session, and confirms that the failed write did not create or alter a durable preference record. The test restores a known durable source in `finally` so later tests do not inherit an unsaved fixture.

The npm verification command runs `tools/verify_all.js`, which executes the source-processing, broad refactor, v1.8.9 UI, v1.9.1 navigation, v1.9.2 metadata, v1.9.3 toolbar/reading-controls and documentation verifiers in that order. Each verifier runs in its own Node process and retains its own engine check. The runner continues after a failed stage so the same invocation exposes downstream results, then returns a non-zero exit status if any required stage failed. This preserves the gate while avoiding the diagnostic blind spot of a chain that stops at the first failure. Run an individual script directly when narrowing a failure; use `npm run verify` for the complete aggregate result.

## v1.9.3 unified toolbar and reader controls

The current toolbar has one responsive structure: Contents and the truncating document title on the left, Search and More on the right. More owns one popover and switches between File, View and Edit subviews; Command and Shortcuts delegate to their pre-existing implementations. No separate mobile toolbar or new menu framework is introduced.

View uses the existing `Settings` store. `autoHide` defaults to `off`; when enabled it hides after a sustained downward-scroll threshold, reveals after a smaller upward threshold, and also supports intentional top-edge pointer/touch reveal. Menus, Find, dialogs, palette, shortcut help, lightbox, TOC and focused toolbar controls suspend hiding. Find remains fixed below the toolbar and all entry points use `Find.show()` so focus and selection are consistent.

Text alignment is one persisted Left/Centre/Justify preference, applied to document prose without changing code or table layout. Width S/M/L are 40/48/60rem inner reading measures; the container's outer `max-width` and its horizontal padding both derive from the single fluid `--gutter` token (`clamp(16px, calc(2.222vw + 8px), 24px)`), so the two declarations cannot drift apart and no family-specific override is used. Publishable replicas retain More, Search, View, Command and Shortcuts. The existing per-document publication-menu preference now controls only the File route; Edit and authoring/import actions are removed from publications.

The v1.9.3 width regression reads each `--measure` preset from `tokens.css`, the `.container` outer `max-width` expression from `content.css`, and the global `border-box` rule from `base.css`. These declarations intentionally live in separate style fragments: checking the container expression in `tokens.css` would be a verifier false negative even though the built layout is correct. The browser smoke measures the actual inner content box for S/M/L under both Sans and Serif (640/768/960 CSS pixels at a 16px root size), then checks that the values are distinct and font-independent.

Publication Help rows contain a direct label span followed by a `.keys` span. The publication transformation reads the first span as the row's action label and removes only import-only labels, plus **File actions** when the File route is excluded. Verification must compare the first child label independently from its shortcut chips; comparing the complete `row.textContent` concatenates both spans and creates a false failure. The publication regression asserts both the visible labels and their route/key hints for File-enabled and File-disabled replicas.

Run the focused jsdom suite with:

```bash
node tools/verify_v193_toolbar.js
```

The optional browser-level interaction/viewport diagnostic uses the same canonical distribution:

```bash
python -m pip install -r requirements-browser.txt
python -m playwright install chromium
python tools/smoke_v193.py
```

The smoke script is an optional browser diagnostic, not a substitute for the required `npm run verify` suite and not a `file://` compatibility claim. It validates the built application in an in-memory Chromium page.

### v1.9.3 menu component and state-driven stylesheets

More, File, View and Edit are one shared menu component, not a popover family: a single fixed `.menu` surface (`--menu-width: 264px`, `--menu-pad: 10px`) whose `.menu-panel` views switch in place. The component vocabulary is closed and shared by every panel: `.menu-title` (one collapsed header row — a `.menu-title-back` left chevron that returns to More, with the ALL CAPS `.menu-title-text` centred above the body; the More home view renders the same centred title with no back control), `.section-label` (Capitalised, muted accent, `margin: 4px 0 4px 8px`), `.menu-item` (icon + text left, shortcut hint or state switch right), `.menu-menu-item` (icon + text left, right chevron), `.menu-separation-line`, `.pop-row` (`margin: 6px 9px`, label left, segmented control right) and `.pop-row-stacked` (same margins, label above a full-width swatch strip). Keep new menu content in this vocabulary; the legacy verifiers assert panel structure (`menu-title`/`menu-title-text`/`menu-title-back`/`menu-body`), File group labels (`Import|Export`) with exactly one separation line, the View setting order (theme, auto-hide, size, line height, width, text align, typeface, Raw HTML, header accent) with its two separation lines, and the geometry tokens.

The menus and the Find layer are mutually exclusive with each other and with the contents drawer: every opening path dismisses the other surfaces. `Find.show()` closes popovers (as before), and `App.openPopover()` now closes an open Find bar. The reading-progress line is its own element outside the toolbar: fixed at the viewport top, it rides the toolbar's bottom edge while the header is shown and docks to `top: 0` when auto-hide collapses it, so it never disappears with the toolbar.

**Auto-hide no longer suspends for an open Find bar.** `toolbarMustStayVisible()` drops the `Find.isOpen` guard, so with auto-hide on the toolbar hides even while Find is active: the Find row slides up with it (`html[data-toolbar-hidden="true"] .search-layer { top: 0 }`, a 0.18s `top` transition matching the toolbar slide), staying visually appended to the reading-progress line exactly as it sits below the toolbar otherwise. Find's match scroll-margin shrinks accordingly (`128px` → `80px`) while the toolbar is hidden. `T5-FIND-AUTOHIDE` and the Chromium smoke cover the hide, the docked geometry and the reveal.

**Toolbar auto-hide slides; it never collapses.** The hidden state is `transform: translateY(-100%)` over the kept 48px layout box. The previous `height: 0` collapse changed the document's layout mid-scroll, and scroll anchoring corrected `scrollY` in the opposite direction — the direction state machine read those corrections as a reverse gesture and the toolbar flickered hidden → visible → hidden during one continuous downward scroll. With no layout change there is nothing to correct, so the state machine only ever sees the user's own deltas. `T1-TOOLBAR-SLIDE` guards this in the jsdom suite; the Chromium smoke drives real wheel events over a long document and requires zero reveal transitions after the hide.

**Contents drawer.** The one deliberate device-class branch is a single `@media (max-width: 1024px)` rule (kept last in the TOC section so it overrides the base rules) that contains exactly two declarations: phones and tablets get a full-width sheet with the resize grip hidden. Nothing else differs by form factor (1.9.5 — the former sideways-panning model, with its max-content rows, hidden scrollbar and trailing mask fade, is removed): the outline body is `overflow-x: hidden` with one-line ellipsized labels everywhere, so the sheet header and the outline column align identically on every device. The resize affordance is the sheet's own right edge: `.toc-resize` is a static 2px strip (the drawer's border, made grabbable) absolutely positioned on the sheet's inner right edge — never a fixed sibling — with a wider invisible ±4px catch area on both sides via `::before`, and it never changes appearance on hover, focus or drag. It drags the width between 240px and half the viewport (`Nav.tocMaxWidth()` — a measured, not fixed, ceiling; a shrinking window re-clamps the live width without overwriting the stored preference), supports ←/→ (Shift for bigger steps) and Home/End from the keyboard once focused, and persists the result as `mdwb:tocWidth`; `Nav` applies it as `--toc-width` on the root so CSS stays the single layout source. `MOBILE_QUERY` (scrim, drawer auto-close, scrollspy suppression) shares the same 1024px line. Row geometry comes from the shared outline tokens: `--toc-icon-slot: 18px`, `--toc-label-gap: 3px`, `--toc-marker-inset: 5px` and `--toc-indent: 16px` (icon slot + gap − marker inset). Parents carry a filled 18px chevron plate (`.toc-toggle`, 5px radius) that rotates when folded; its centred 24px button hit area uses negative inline margins so its flex contribution remains the shared 18px slot. Leaves reserve the same slot (`.toc-leaf-slot`) with a 4px dot inset 5px, so sibling labels align; rows remain 31px-min flex rows rounding at 5px on every pointer class. No `data-hover` or `data-pointer` capability rule may change TOC dimensions or spacing: the 18px icon slot, 16px derived indent, row height and label padding all remain owned by `chrome.css`. Earlier touch-only 24px slot and 44px row/link overrides made the mobile/tablet outline visibly wider-spaced than desktop even after the old link-padding defect was fixed. V16 now rejects capability-specific TOC selectors and pins the shared geometry plus the 24px disclosure hit area. Branches are a guide rail: `.toc-children` indents one `--toc-indent` per level with a 1px rail at half an icon slot (`calc(var(--toc-icon-slot) / 2)`), and the sheet header (56px minimum, the shared `--space-3` inset) shares that inset with the outline body, so the heading, the first row's marker and the collapse control align on every form factor. The active row is highlighted in place — the drawer never auto-scrolls to it (`setActive` only expands ancestors and toggles the row state). Links never wrap — CSS ellipsizes them, and `Nav.buildHeadingList` hard-clamps labels at 600 characters (full title kept in the `title` attribute).

**One focus treatment for every form input:** the accent border plus a soft 3px accent ring (`border-color: var(--accent-color); box-shadow: 0 0 0 3px var(--btn-active)`), no outline — shared by `.form-control`, the recessed URL row (via `:focus-within`) and the Find field. The command-palette input is the deliberate exception: it sits framed inside the palette shell, so it keeps its bare, ringless focus.

Outside the drawer's device-class branch the stylesheets still contain **no media queries** — the `T1-MEDIA-QUERY-SCOPE` regression fails the build if any `@media` other than the drawer's `max-width: 1024px` appears. Adaptivity flows through three mechanisms, all of them plain attribute-driven CSS:

1. **Capability state.** `boot.js` resolves hover, pointer precision and reduced motion before first paint and writes `data-hover`, `data-pointer` and `data-reduced-motion` on the root; `watchCapabilityQueries()` (in `core/utilities.js`, called from `App.boot`) keeps them in sync through `matchMedia` change listeners. The 44px touch targets, no-sticky-hover rules and reduced-motion global rule select these attributes.
2. **Print state.** `event-bindings.js` toggles `data-printing` on the root from the existing `beforeprint`/`afterprint` hooks, so every print path (menu item, Ctrl/Cmd+P, the browser's own command) switches in the paged rules. `@page` stays a top-level paged-media rule.
3. **Fluid values.** Where a compact breakpoint used to step (toolbar inline padding, reading gutters, modal padding, label wrapping), single `clamp()`/`min()` expressions now interpolate continuously; the Find row is one intrinsic 48px layout at every width (32px field and buttons, content-sized match count).

Chrome heights are shared: the toolbar and the Find row are both `var(--header-height)` (48px), and every single-line form input is a 32px measure (`.form-control:not(.form-control--multiline)`); textareas keep their own multiline measure. The URL field's recessed surface row is 32px with 12px of inner padding on the input.


## Versioned standalone release (G2)

The canonical distribution remains `dist/markdown_webbook.html`. The release package helper copies those exact bytes to a versioned asset and writes a standard SHA-256 sidecar; it does not rebuild or modify the HTML:

```bash
node tools/package_release.js --out ./release-assets --tag v1.9.5
cd release-assets
sha256sum --check markdown-webbook-v1.9.5.html.sha256
```

The resulting files are `markdown-webbook-v1.9.5.html` and `markdown-webbook-v1.9.5.html.sha256`. Checksum verification should be performed from the directory containing both files. The helper validates `package.json`, `package-lock.json`, runtime `APP_VERSION`, the canonical `dist/` artifact and the supplied tag before writing assets.

`.github/workflows/release.yml` runs when the repository owner pushes a version tag. It rebuilds and verifies the source, checks the public Pages demo's embedded runtime version, packages and checksums the exact canonical HTML, and then opens a **draft release** with the two verified assets attached to the already-pushed tag. The release is always created as a draft: publishing it is a deliberate human step — a maintainer reviews the draft (assets, checksum, notes) and publishes it from the GitHub Releases page. The workflow itself has no publishing path; `gh release create` runs with `--draft`, so an unattended push of a tag can never produce a published release. Cross-engine browser checks remain available separately as an optional manual diagnostic. The workflow does not create or push a tag. Only its final draft-release job has `contents: write`; validation jobs use read-only permissions.

The repository archive does not configure GitHub Pages deployment. Before pushing a release tag, merge the release source to the configured Pages branch, allow the public demo to update, and confirm its runtime version. `tools/check_live_demo.py --expect 1.9.5` performs that check. The release workflow fails rather than claiming demo parity if the deployed demo is stale or unavailable. No remote release is created as part of local development or ZIP packaging.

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

#### URL import loading feedback retained in v1.9.3

The URL import submit action uses the `.is-loading` state to replace its visible label with a compact spinner. The action remains disabled and `aria-busy="true"` while the request is active; its accessible name changes from “Open Markdown file” to “Opening Markdown file”. The spinner remains visible when reduced motion is enabled, but does not rotate. The U09/U07 integration checks cover both the static styling contract and the active busy state. This loading treatment was corrected in the v1.9.2 verification-fix baseline and is preserved by v1.9.3.

The canonical URL rejection check snapshots the entire stored metadata record before submission. This is intentional: explicit empty values are meaningful saved metadata and must not be confused with absent keys. A rejected canonical value must leave the complete record unchanged.
