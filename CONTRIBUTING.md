# Contributing

Thank you for considering a change to Markdown Webbook. The project is a local-first Markdown reader and publisher whose distributed application must remain one standalone HTML file.

## Where changes belong

- Application logic belongs in the cohesive source module under `src/js/app/` that owns the behaviour. Follow the existing separation into core, Markdown, persistence, documents, reader, application and UI concerns.
- The modules are ordered source fragments assembled into one private IIFE, not independently loaded browser ES modules. Update `APP_MODULES` in `build.js` when adding, moving or removing a source file.
- HTML structure belongs in `src/index.html`; styles belong in the existing `src/styles/` files; the built-in sample belongs in `src/content/default-document.md`.
- Vendored libraries under `src/vendor/` should not be upgraded or modified unless the change requires it and compatibility is established.

## Development setup

Use Node.js in the root package's supported verification range (`^22.22.2 || ^24.15.0 || >=26.0.0`) for the complete npm workflow. Then install the exact locked dependencies:

```bash
npm ci
```

The dependency-free build script itself supports Node.js 16 and newer; see [Development](docs/DEVELOPMENT.md) for the distinction.

## Validation before submitting

Run the build and regression suite:

```bash
npm run build
npm run verify
```

Run the fast browser compatibility gate (Python Playwright and Chromium required):

```bash
python -m pip install -r requirements-browser.txt
python -m playwright install chromium
python tools/browser_compat.py --engine chromium --mode both --require-file
```

Before a release, install all engines and run the full matrix:

```bash
python -m playwright install chromium firefox webkit
python tools/browser_compat.py --engine all --mode both --require-file
```

Playwright WebKit is not a claim of branded Safari testing. See [Development](docs/DEVELOPMENT.md) for file-origin reporting, release packaging, checksums and the product-claims checklist.

If a change affects the source/build contract, verify that two consecutive builds are byte-identical and that the committed `dist/markdown_webbook.html` is updated. Preserve the security boundary for untrusted Markdown, the existing `mdwb:` storage keys, `window.MDWebbook`, publication/embedded-document flags, `file://` behaviour and single-file distribution.

## Documentation

Update documentation when user-visible behaviour, source organisation, build instructions or contributor workflows change:

- [User guide](docs/USER_GUIDE.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Development](docs/DEVELOPMENT.md)
- [Changelog](CHANGELOG.md)

Keep the README as the project landing page rather than duplicating detailed instructions. Do not add release dates or claim a feature exists unless the implementation and validation support it.

## Architectural conventions

Prefer cohesive modules and explicit dependencies. Avoid arbitrary fragmentation, duplicate implementations, hidden global state, circular dependencies, generic service containers, event buses, new build tools and unnecessary runtime dependencies. Keep source readable and keep architecture documentation aligned with the actual build manifest.
