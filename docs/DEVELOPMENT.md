# Development and Verification

## Prerequisites and Node.js versions

There are two different Node.js requirements:

- **Standalone build:** `build.js` uses Node.js built-ins only and documents a minimum of Node.js 16. No npm packages are needed to run `node build.js` directly.
- **Repository verification workflow:** the root `package.json` engine range is `^22.22.2 || ^24.15.0 || >=26.0.0`. The jsdom 30 / undici 8 verification stack requires this range; the harness checks the engine before loading jsdom. The GitHub Actions workflow selects Node.js 24.

The root package is the one supported npm development workflow. It owns the build and verification scripts and the `jsdom` development dependency. There is no separate tools package manifest.

## Setup

From the repository root:

```bash
npm install
```

This installs the verification dependency. It is not required for building or using the standalone application.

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

The harness is `tools/verify_refactor.js`. It executes the built standalone HTML under jsdom using the real vendored `marked`, real DOMPurify and the assembled application. It exercises Markdown parsing, sanitisation, application integration, preferences, persistence, navigation, search, command palette, imports, clipboard handling, media stripping, exports, publication, lightbox interaction and security/containment guarantees.

The supplied v1.8.7 baseline recorded 182 jsdom checks. The refactored result should be reported using the actual output of `npm run verify`; do not remove or weaken assertions to preserve a historical count.

## Optional browser smoke test

Where Playwright and Chromium are available:

```bash
python -m pip install playwright
python -m playwright install chromium
python tools/smoke_v187.py
```

The latest baseline browser smoke script is `tools/smoke_v187.py`. It drives real browser interactions and checks the recent document-menu, import, clipboard, media, publication, metadata and lightbox behaviour. Historical `smoke_v171.py` through `smoke_v186.py` scripts are retained as baseline tooling.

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

- `package.json` remains version `1.8.7`.
- `src/js/app/index.js` defines runtime `APP_VERSION` as `1.8.7`.
- `build.js` checks package/runtime version agreement.
- The root package owns `build` and `verify` scripts; there is no `npm test` script.
- `package-lock.json` is the root npm lockfile.
- Do not add dependencies for source concatenation or browser runtime functionality.
