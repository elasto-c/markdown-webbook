# User Guide

Markdown Webbook is a standalone Markdown reader and publisher. Its HTML file contains the reader, styles, application code, vendored libraries and an embedded welcome document. Reading, parsing, sanitisation and export run locally in the browser; no application server or account is required.

## Getting started

1. Download the standalone HTML from the [project's Releases page](https://github.com/elasto-c/markdown-webbook/releases), or use the repository's committed [`dist/markdown_webbook.html`](https://github.com/elasto-c/markdown-webbook/blob/main/dist/markdown_webbook.html) build when a tagged release is not yet available.
2. Open the file in a modern browser. A web server is not required; direct `file://` use is supported, although browser storage and clipboard permissions vary by engine and origin.
3. Use the document menu to open a file, paste Markdown or open a Markdown URL. The welcome screen also exposes the same three entry actions.

## Importing documents

**Local files.** The file picker and drag-and-drop accept `.md`, `.markdown`, `.mdown`, `.mdx` and `.txt` filenames, as well as supported text/Markdown MIME types. The original filename and extension are retained for download naming. Files larger than **10 MiB** are rejected before the complete source is read.

**Markdown URLs.** **Open from url…** makes an explicit HTTP(S) request to the address you enter. When the URL path ends in a filename extension, only `.md`, `.markdown` and `.mdx` are accepted. A path with no final extension is also accepted; when a filename can be inferred from the final path segment, the download name is given a `.md` extension. Query strings and fragments do not change the path-extension check. Other explicit extensions are rejected. Responses are limited to **10 MiB** while consumed and requests time out after 30 seconds. During a request, use **Cancel import**, the close control, the backdrop or <kbd>Esc</kbd> to cancel. A failure, timeout or cancellation leaves the current document unchanged and keeps the URL available for retry. The URL importer and Document properties share the same modal shell, with a fixed heading and action footer around a scrollable content area.

**Clipboard and pasted text.** **Paste from clipboard** uses `navigator.clipboard.readText()`. The read is invoked directly within the click or keyboard gesture so the browser's permission flow can run. Clipboard and dropped/pasted text are limited to **10 MiB of UTF-8 source**. The browser returns clipboard text as a complete string, so its size is checked after the API supplies it but before further processing. Denied, empty, unsupported and non-text clipboard contents produce a recoverable message rather than a partial import.

All import routes use the same media-preparation policy before rendering and source persistence. See [Media on import](#media-on-import).

## Reading workflow

Markdown Webbook uses `marked` with GitHub Flavoured Markdown enabled, followed by DOMPurify sanitisation and reader enhancements. It supports headings, paragraphs, emphasis, strikethrough, lists, blockquotes, links, images, tables, task lists, autolinks, fenced code and frontmatter metadata. **Footnotes are not currently implemented.** Raw HTML is handled by the per-document policy described below.

| Action | How |
|---|---|
| Open a local file | Document menu → **Open Markdown file…**, <kbd>Ctrl</kbd>+<kbd>O</kbd>, or drag a supported text/Markdown file onto the page |
| Open from a URL | Document menu → **Open from url…** — HTTP(S); `.md`, `.markdown` and `.mdx` suffixes are accepted, and extensionless paths are allowed |
| Paste from clipboard | Document menu → **Paste from clipboard** or <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> |
| Table of contents | Contents button or <kbd>T</kbd> — nested headings with scroll tracking |
| Command palette | <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>K</kbd> — jump to headings and run actions |
| Search | <kbd>/</kbd> or <kbd>Ctrl</kbd>+<kbd>F</kbd> — next/previous match navigation; a `+` after 2,000 means additional results exist beyond the display limit |
| Shortcut map | <kbd>?</kbd> — keyboard reference |
| Reading settings | **Aa** — theme, typeface, text size, reading width, line height and header accent |
| Code blocks | Per-block **COLLAPSE** and **WRAP** controls, line numbers and copy |
| Tables | Wide tables expose a named keyboard-scroll region and a subtle overflow cue. Touch swipe, keyboard scrolling and mouse drag are supported. Tables that fit do not add an extra keyboard stop. |
| Task lists | Checkboxes are interactive; their state is stored per document when browser storage permits |
| Panels | The contents drawer and Find layer are mutually exclusive |
| Images | Click to open the lightbox; wheel/trackpad zoom and supported pointer/touch pinch and pan are available. Press <kbd>Esc</kbd>, the close button or the backdrop to dismiss. |

**Raw HTML policy.** The reading settings provide `Raw HTML: Sanitise / Strip`. Sanitise passes rendered HTML through DOMPurify and the application's URL restrictions. Strip removes raw HTML from Markdown source while protecting supported code contexts. This does not replace the sanitisation boundary for rendered output.

**Contents navigation.** Open the Contents drawer to see the document outline. Entries with nested headings have their own independently collapsible disclosure control: use the heading text to navigate, or the chevron button to expand/collapse that branch. The current heading's ancestor path is opened automatically so the active section remains visible. Branches that contain the current heading cannot be collapsed until navigation moves outside them.

**Printing.** Use Document menu → **Print / save as PDF**, or <kbd>Ctrl</kbd>+<kbd>P</kbd>. For documents with headings, the print output begins with a generated hierarchical **Contents** section. Its links reuse the document's heading IDs. Documents without headings do not receive an empty contents section. Browser pagination and PDF link behaviour depend on the browser's print implementation; page numbers and native PDF outline bookmarks are not generated. Print styling carries the reader's supported typography and theme settings into the browser's print flow.

## Media on import

The document menu setting is named **Strip media on import** and is off by default.

- **Off:** supported Markdown and HTML media constructs remain in the source. When the document renders, the browser may load referenced images, audio or video from their original URLs or relative paths. These are normal browser resource loads; Markdown Webbook does not fetch or probe them itself.
- **On:** supported embedded media constructs are removed from the source before it is rendered and stored. This includes supported Markdown images (including reference forms and linked badges) and supported raw HTML image/audio/video/picture/source/track constructs. The rule is structural, not host-based: supported relative/local-path media constructs are removed as well as remote destinations. Ordinary links, prose and protected code examples remain.

The preference is applied at import time across file, drag-and-drop, URL and clipboard imports. Changing it affects subsequent imports; it does not retroactively rewrite the currently open source. The setting is stored under the existing `mdwb:stripMedia` preference when browser storage is available.

## What Markdown Webbook remembers

The recovery model is intentionally small; it is not a document library.

- **One current-document slot:** an ordinary imported document is saved in browser `localStorage` under `mdwb:current` when the write succeeds. A reader shell **without embedded content** can restore that last successfully saved document at startup. This distributed HTML includes an embedded welcome document, which takes precedence when this copy is reopened; it does not reopen the last imported document instead of its embedded sample.
- **Reading position:** scroll position is stored in `sessionStorage` under a document-specific `mdwb:scroll:` key. It can be restored in the same tab session when the same document is loaded and session storage is available. It is not a durable bookmark and is not shared with a new tab session.
- **Reader settings and document preferences:** themes, reading settings, task state and publication preferences use browser-local storage where available. Some setting and preference changes remain applied in memory for the current session if a write fails, but they are not guaranteed to survive a reload.
- **Failed document saves:** the document remains readable in the current session, but the application warns that a refresh may lose it. Do not interpret that warning as a durable save. Markdown Webbook does not provide automatic cloud backup or cross-device synchronisation.

The application remembers one saved ordinary document, not a recent-document history or multi-document library. Browser storage availability and lifetime can differ between `file://` and HTTP origins. If storage is unavailable or full, reading and rendering remain available, but durable recovery cannot be promised.

## Feedback

Routine confirmations disappear after a short interval. Recoverable errors remain visible longer. Important action-required storage warnings stay until dismissed with **Dismiss notification**. Notifications do not move keyboard focus when they appear.

## Publishing and export

The Document menu provides:

1. **Edit HTML metadata** — opens Document properties in a readable state. Choose **Edit properties** to change the title, author(s), description, publication date, modified date, canonical URL or preview image. Authors are entered one per line. Publication date and modified date use the browser's native date picker (stored as `YYYY-MM-DD`); the publication date falls back to frontmatter `date` when no explicit value is stored. A modified date is never generated automatically. **Save changes** commits the values and returns to the readable properties view; **Cancel** discards the current edit and also returns to that view. Neither action closes the properties dialog. Save confirmations, validation errors and persistence warnings appear only as toast notifications, not as messages inside the dialog. Empty stored values clear their corresponding properties; an explicitly cleared title is presented as *Untitled*.
2. **Preview image** — select a JPEG, PNG or WebP image up to 256 KiB. Its actual file signature and decoded image are checked before it is accepted. The image is stored as a data URL in the existing per-document preferences and embedded in the publishable HTML; no image upload or remote fetch is performed.
3. **Canonical URL** — accepts only valid HTTP(S) URLs. It is metadata for the published document and does not change import provenance or trigger a request.
4. **Strip media on import** — controls the source transformation for subsequent imports; it is not a publication-time rewrite of the current document.
5. **Include document menu in publication** — controls whether the published reader replica displays the document menu.
6. **Export publishable HTML** — creates a standalone reader replica with authoring controls and import-only actions removed. Document metadata is written to standard head metadata and Open Graph/Twitter/X fields where applicable.

A preview image embedded as a data URL makes the HTML self-contained, but external social crawlers and link-preview services may require a publicly retrievable HTTP(S) image and may ignore the embedded image. The exported tags do not guarantee a social preview. When no article description is set, the generic Markdown Webbook shell description is removed rather than reused as the document description.

Other actions include **Copy Markdown**, **Copy rendered text**, **Download .md** (the label follows an imported extension such as `.mdx`), **Export standalone HTML**, and **Print / save as PDF**.

A standalone export contains the reader and current document in one HTML file. If the document retains external media references because stripping was off at import, a browser opening that export may still load those media resources. The application's code and styles themselves do not require runtime CDN requests.

## Compatibility and network behaviour

Optional browser compatibility diagnostics are available for Chromium, Firefox and Playwright WebKit. Playwright WebKit is an engine-level test and is not proof of testing branded Safari. Real Safari and Edge versions require separate manual validation before making a version-specific compatibility claim. The optional diagnostic tests the standalone artifact separately from `file://` and local HTTP; browser storage and clipboard permissions may differ by origin.

The application makes an application-initiated network request only when the user submits an HTTP(S) Markdown URL. Independently, the browser may load media resources retained in a document when **Strip media on import** is off. No account, application backend, analytics or telemetry is used. Clipboard import depends on the browser's Async Clipboard API and its permission/security-context rules; where unavailable or denied, the user receives an error rather than an automatic fallback that bypasses the browser's permission model.
