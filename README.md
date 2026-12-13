# Markdown Webbook

**A self-contained Markdown reader and publisher in one standalone HTML file.**

Markdown Webbook opens Markdown documents for comfortable reading, then exports standalone HTML or a publishable edition. The application runs locally in the browser, needs no installation or runtime dependency downloads, and works directly from `file://`.

**Current version: 1.8.9**

## Live demo

[Open the live Markdown Webbook demo](https://elasto-c.github.io/markdown-webbook/dist/markdown_webbook.html).

## Get started

Download [`dist/markdown_webbook.html`](dist/markdown_webbook.html) from this repository and open it in a modern browser. Use **Open Markdown file…**, paste Markdown, drag a file onto the page, or use **Open from url…** to begin reading. The same document menu contains the export and publication actions.

To build the standalone file from source, see [Development](docs/DEVELOPMENT.md).

## Features

**Reading:** CommonMark and GitHub Flavoured Markdown rendering; frontmatter support; heading navigation and table of contents; scrollspy and reading progress; in-document search; command palette and keyboard help; reader typography, theme and layout settings; code-block controls and syntax highlighting; interactive task lists; responsive tables; image lightbox with zoom and pan; print styling.

**Importing:** Local Markdown/text files, drag and drop, user-initiated Markdown URL import, and clipboard text import.

**Publishing and export:** Markdown download and copy, rendered-text copy, standalone HTML export, publishable HTML export with authoring controls removed, publication metadata, and print/save as PDF.

**Privacy and portability:** Local-first processing and preference storage; no runtime framework, CDN or external script dependency; user-controlled remote-media stripping; vendored Markdown and sanitisation libraries; one standalone HTML distribution.

## Documentation

- [User guide](docs/USER_GUIDE.md) — importing, reading, settings, exports and publishing.
- [Architecture](docs/ARCHITECTURE.md) — source modules, runtime pipeline and distribution design.
- [Development](docs/DEVELOPMENT.md) — prerequisites, build process, verification, browser smoke tests and CI.
- [Changelog](CHANGELOG.md) — historical release notes and current repository-state notes.
- [Contributing](CONTRIBUTING.md) — practical guidance for project changes.
- [MIT License](LICENSE).

## Project characteristics

- **One-file distribution:** HTML, CSS, JavaScript, vendored libraries and the default sample document are embedded in `dist/markdown_webbook.html`.
- **No installation:** open the artifact directly in a modern browser.
- **Local-first:** reading, rendering, settings persistence, export and publication generation run on-device. Network access occurs only for an explicitly requested Markdown URL import or when the browser loads remote media that has not been stripped.
- **Reproducible source:** the committed distribution is assembled from readable source files by `node build.js` and checked in CI.

The project is distributed under the MIT License.
