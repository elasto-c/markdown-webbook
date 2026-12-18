# Markdown Webbook

**A self-contained Markdown reader and publisher in one standalone HTML file.**

Markdown Webbook opens Markdown documents for comfortable reading, then exports standalone or publishable HTML. The application has no account, installation step, runtime framework or external script dependency. Reading, rendering and publishing are performed locally in the browser, and the downloadable file can be opened directly from `file://`.

**Current version: 1.9.5**

## Try it or download it

- **[Try the live demo](https://elasto-c.github.io/markdown-webbook/dist/markdown_webbook.html)** — open the hosted reader in your browser.
- **[Download the latest standalone release](https://github.com/elasto-c/markdown-webbook/releases)** — tagged releases provide a versioned HTML file and its SHA-256 checksum. If no release is published yet, the [committed standalone build](https://raw.githubusercontent.com/elasto-c/markdown-webbook/main/dist/markdown_webbook.html) is available directly from the repository.
- **[Browse the source repository](https://github.com/elasto-c/markdown-webbook)** — source, build instructions and project history.

To use a downloaded file, open `markdown-webbook-v1.9.5.html` in a modern browser. Use **Open Markdown file…**, drag a supported file onto the page, **Paste from clipboard**, or **Open from url…** to begin reading.

## What it does

**Reading:** CommonMark and GitHub Flavoured Markdown rendering; frontmatter; a hierarchical table of contents with independently collapsible branches; heading navigation, scrollspy and reading progress; in-document search; a unified TOC/title/Search/More toolbar; File, View and Edit subviews; the existing command palette and keyboard help; persisted auto-hide, theme, typography, width and three-state text alignment controls; code-block controls and syntax highlighting; interactive task lists; accessible horizontally scrollable tables with sticky column headers on long tables; and a media viewer for images, GIFs and videos — every media item in the document is one navigable collection with a counter, an information panel, native-size and download tools, and Gallery-Mode-exact zoom, pan and swipe gestures.

**Importing:** Local Markdown/text files, drag and drop, user-initiated HTTP(S) Markdown URL import, and clipboard text import. Imports have a 10 MiB source limit; URL requests also have a 30-second timeout and cancellation.

**Publishing and export:** Markdown download and copy, rendered-text copy, standalone HTML export, publishable HTML export with authoring controls removed, publication metadata (including a document favicon), and print/save as PDF that follows the reading settings and prints the document itself, with no generated contents page. In published readers, More, Search, View, Command and Shortcuts remain available; the document publication preference controls only the File submenu.

## Toolbar and reading controls

The toolbar has one responsive structure: the contents control and current document title sit on the left; Search and More sit on the right. More opens File, View and Edit subviews, plus the existing Command palette and Shortcuts panel. View contains the persisted reader settings. Toolbar auto-hide is off by default; when enabled it follows deliberate scroll-direction thresholds, can be revealed from the top edge by pointer or touch, and stays visible while Find, menus, dialogs, the palette, shortcuts or focused toolbar controls are active. Find remains directly below the toolbar. Text alignment has Left, Centre and Justify states and applies to document prose without changing code or table layout. S/M/L reading widths use font-independent physical measures.

## Local-first, with a clear network boundary

Markdown parsing, rendering, sanitisation, preference handling, export and publication generation run in the browser. The application does not use an account, application backend, analytics or telemetry. Network access for Markdown is limited to an explicitly requested Markdown URL import. Separately, the browser may load image, audio or video resources referenced by an imported document when those media constructs are retained.

The **Strip media on import** preference (off by default) removes supported embedded media constructs before rendering and saving the imported source. It is syntax-based, so it also removes supported relative/local-path media constructs; it does not classify destinations by host. Literal examples inside protected Markdown code remain intact.

## Distribution and verification

The canonical build is [`dist/markdown_webbook.html`](dist/markdown_webbook.html). It contains the HTML shell, styles, application code, vendored Markdown/sanitisation libraries and embedded welcome document. The build is reproducible and the CI workflow checks the committed distribution against its sources. Pushing a version tag runs the release workflow, which verifies the source and packages a byte-identical, versioned standalone file with its SHA-256 sidecar — and then opens the release as a **draft**: every automated release stays a draft until a maintainer reviews it and publishes it by hand. The workflow itself never publishes a release.

Optional Playwright compatibility checks are retained for Chromium, Firefox and WebKit and can be run manually. They report direct `file://` and local HTTP results separately; an in-memory diagnostic is not counted as either. Playwright WebKit is an engine-level signal, not a claim that branded Safari has been tested. These browser checks are not mandatory CI or release gates.

## Documentation

- [User guide](docs/USER_GUIDE.md) — importing, reading, privacy/media behaviour, recovery and publishing.
- [Architecture](docs/ARCHITECTURE.md) — source modules, runtime pipeline and distribution design.
- [Development](docs/DEVELOPMENT.md) — prerequisites, build, verification, browser matrix and release process.
- [Changelog](CHANGELOG.md) — historical release notes.
- [Contributing](CONTRIBUTING.md) — practical contributor guidance.
- [MIT License](LICENSE).

The project is distributed under the MIT License.
