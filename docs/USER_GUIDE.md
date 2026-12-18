# User Guide

Markdown Webbook is a standalone Markdown reader and publisher. Its HTML file contains the reader, styles, application code, vendored libraries and an embedded welcome document. Reading, parsing, sanitisation and export run locally in the browser; no application server or account is required.

## Getting started

1. Download the standalone HTML from the [project's Releases page](https://github.com/elasto-c/markdown-webbook/releases), or use the repository's committed [`dist/markdown_webbook.html`](https://github.com/elasto-c/markdown-webbook/blob/main/dist/markdown_webbook.html) build when a tagged release is not yet available.
2. Open the file in a modern browser. A web server is not required; direct `file://` use is supported, although browser storage and clipboard permissions vary by engine and origin.
3. Open **More → File** to open a file, paste Markdown or import a Markdown URL. The welcome screen also exposes the same three entry actions.

## Importing documents

**Local files.** The file picker and drag-and-drop accept `.md`, `.markdown`, `.mdown`, `.mdx` and `.txt` filenames, as well as supported text/Markdown MIME types. The original filename and extension are retained for download naming. Files larger than **10 MiB** are rejected before the complete source is read.

**Markdown URLs.** **Open from url…** makes an explicit HTTP(S) request to the address you enter. When the URL path ends in a filename extension, only `.md`, `.markdown` and `.mdx` are accepted. A path with no final extension is also accepted; when a filename can be inferred from the final path segment, the download name is given a `.md` extension. Query strings and fragments do not change the path-extension check. Other explicit extensions are rejected. Responses are limited to **10 MiB** while consumed and requests time out after 30 seconds. During a request, use **Cancel import**, the close control, the backdrop or <kbd>Esc</kbd> to cancel. A failure, timeout or cancellation leaves the current document unchanged and keeps the URL available for retry. Error copy distinguishes what the browser can actually report — an unsupported address or file type, an HTTP error status, a timeout, a response over the size limit, an empty file, an HTML page instead of Markdown, and a binary response — while network-level failures stay honestly general: browsers deliberately do not tell a page whether a request failed because of DNS, TLS, being offline, or the remote site not permitting cross-origin reads, so the generic message names the cross-origin possibility as a cause to check instead of claiming to know it. The URL importer and Document properties share the same modal shell, with a fixed heading and action footer around a scrollable content area.

**Clipboard and pasted text.** **Paste from clipboard** uses `navigator.clipboard.readText()`. The read is invoked directly within the click or keyboard gesture so the browser's permission flow can run. Clipboard and dropped/pasted text are limited to **10 MiB of UTF-8 source**. The browser returns clipboard text as a complete string, so its size is checked after the API supplies it but before further processing. Denied, empty, unsupported and non-text clipboard contents produce a recoverable message rather than a partial import.

All import routes use the same media-preparation policy before rendering and source persistence. See [Media on import](#media-on-import).

## Reading workflow

Markdown Webbook uses `marked` with GitHub Flavoured Markdown enabled, followed by DOMPurify sanitisation and reader enhancements. It supports headings, paragraphs, emphasis, strikethrough, lists, blockquotes, links, images, tables, task lists, autolinks, fenced code and frontmatter metadata. **Footnotes are not currently implemented.** Raw HTML is handled by the per-document policy described below.

| Action | How |
|---|---|
| Open a local file | **More → File → Open Markdown file…**, <kbd>Ctrl</kbd>+<kbd>O</kbd>, or drag a supported text/Markdown file onto the page |
| Open from a URL | **More → File → Open from url…** — HTTP(S); `.md`, `.markdown` and `.mdx` suffixes are accepted, and extensionless paths are allowed |
| Paste from clipboard | **More → File → Paste from clipboard** or <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> |
| Table of contents | Toolbar contents button or <kbd>T</kbd> — nested headings with independently collapsible branches (the outline starts fully expanded; a header control folds or unfolds every branch at once). On phones and tablets the sheet spans the whole viewport and renders the outline exactly like the desktop drawer — same column, same alignment, and long headings ellipsize identically. On larger screens its width is dragged from the plain 2px strip at its right edge — anywhere up to the centre of the screen — (or nudged with ←/→, Shift for bigger steps, Home/End for the limits, once focused) and the preferred width is remembered; the strip never changes appearance while hovering or dragging. The current heading is marked by its leading icon and label turning the accent colour and by `aria-current="location"`; the outline never scrolls itself to follow it, and the reading position never re-opens a branch you folded — a folded branch that hides the current heading shows a small accent dot instead |
| Search | Toolbar Search button, <kbd>/</kbd> or <kbd>Ctrl</kbd>+<kbd>F</kbd> — next/previous match navigation; a `+` after 2,000 means additional results exist beyond the display limit |
| Favicon | **More → Edit → Edit HTML metadata → Favicon** — add, replace or remove the document's icon (PNG, JPEG, WebP or ICO up to 64 KiB, embedded locally); the reader's tab icon follows the document, and standalone/publishable HTML exports carry it |
| Share | **More → Share** — offered only while the document has a reasonably valid Canonical URL (**Edit HTML metadata**): opens the operating system's share sheet with the document's title and that URL; where no share sheet is available (or it fails), the link is copied to the clipboard instead. The action travels with standalone and publishable HTML exports |
| Command palette | **More → Command** or <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>K</kbd> — jump to headings and run actions |
| Shortcut map | **More → Shortcuts** or <kbd>?</kbd> — keyboard reference |
| Reader settings | **More → View** — theme, auto-hide toolbar, then text size, line height, reading width, text alignment, typeface, Raw HTML policy and header accent, grouped behind one separation line |
| Document metadata | **More → Edit → Edit HTML metadata** — opens the existing Document properties dialog |
| Code blocks | Per-block **COLLAPSE** and **WRAP** controls, line numbers and copy |
| Tables | Wide tables expose a named keyboard-scroll region and a subtle overflow cue. Touch swipe, keyboard scrolling and mouse drag are supported. Tables that fit do not add an extra keyboard stop. Long tables with an explicit header — a real `<thead>`, or a first row made entirely of header cells — keep their column headings pinned below the toolbar (below the Find row while search is open, or at the viewport top with auto-hide) while the table body scrolls underneath; the pinned header tracks horizontal panning, and tables without an explicit header never get one invented. |
| Task lists | Checkboxes are interactive; their state is stored per document when browser storage permits |
| Panels | The contents drawer, the Find layer and the More menu are mutually exclusive: opening one dismisses the other. Find remains a 48px row directly below the toolbar; when the toolbar auto-hides, the Find row docks to the top of the viewport, staying visually appended to the reading-progress line. The reading-progress line stays pinned to the top of the viewport even while the toolbar is auto-hidden. |
| Images | Click to open the lightbox; wheel/trackpad zoom and supported pointer/touch pinch and pan are available. Press <kbd>Esc</kbd>, the close button or the backdrop to dismiss. |

**Toolbar auto-hide.** The **More → View → Auto-hide Toolbar** setting is off by default. When enabled, sustained downward reading scroll hides the toolbar; upward movement reveals it after a smaller threshold. A pointer movement or touch press at the top edge also reveals it. The toolbar remains visible while More, the command palette, a dialog, the shortcut panel or the contents drawer is active, and while a toolbar control has focus. An open Find bar does not pin the toolbar: when auto-hide kicks in, the toolbar slides away and the Find row docks to the reading-progress line at the top of the viewport, staying usable; it returns below the toolbar once the toolbar is revealed again.

**Text alignment and width.** **More → View → Text align** has three states: Left, Centre and Justify. Alignment applies to document prose and does not change code-block or table layout. Width S/M/L presets use fixed layout measures rather than font-dependent `ch` units, so a preset keeps the same physical reading measure when switching between Sans and Serif. The default width remains Medium.

**Raw HTML policy.** **More → View** provides `Raw HTML: Sanitise / Strip`. Sanitise passes rendered HTML through DOMPurify and the application's URL restrictions. Strip removes raw HTML from Markdown source while protecting supported code contexts. This does not replace the sanitisation boundary for rendered output.

**Contents navigation.** Open the Contents drawer to see the document outline. Entries with nested headings have their own independently collapsible disclosure control: use the heading text to navigate, or the chevron button to expand/collapse that branch. The outline starts fully expanded, and the header's fold control collapses or re-opens every branch at once. The active heading follows the reading position: its row is marked by the leading icon and label turning the accent colour, and selecting a row scrolls the document to that heading. A branch you folded stays folded — the reading position never re-opens it; instead, a folded branch that currently hides the active heading is flagged with a small accent dot at the end of its row.

**Printing.** Use **More → File → Print / save as PDF**, or <kbd>Ctrl</kbd>+<kbd>P</kbd>. The print output is the document itself — no contents page is rendered, and what a saved PDF contains beyond the printed pages (bookmarks/outline, further metadata) is decided by the browser's print pipeline rather than the page. The PDF's Title metadata carries the document's effective title in engines that embed it. Browser pagination depends on the browser's print implementation. Print styling carries the reader's supported typography and theme settings into the browser's print flow.

## Media on import

The **More → File** setting is named **Strip media on import** and is off by default.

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

The **More** menu separates reader and authoring actions. **More → Edit** opens Document properties; **More → File** provides document operations. The File submenu provides:

1. **More → Edit → Edit HTML metadata** — opens Document properties in a readable state. Choose **Edit properties** to change the title, author(s), description, publication date, modified date, canonical URL or preview image. Authors are entered one per line. Publication date and modified date use the browser's native date picker (stored as `YYYY-MM-DD`); the publication date falls back to frontmatter `date` when no explicit value is stored. A modified date is never generated automatically. **Save changes** commits the values and returns to the readable properties view; **Cancel** discards the current edit and also returns to that view. Neither action closes the properties dialog. Save confirmations, validation errors and persistence warnings appear only as toast notifications, not as messages inside the dialog. Empty stored values clear their corresponding properties; an explicitly cleared title is presented as *Untitled*.
2. **Preview image** — select a JPEG, PNG or WebP image up to 256 KiB. Its actual file signature and decoded image are checked before it is accepted. The image is stored as a data URL in the existing per-document preferences and embedded in the publishable HTML; no image upload or remote fetch is performed.
3. **Canonical URL** — accepts only valid HTTP(S) URLs. It is metadata for the published document and does not change import provenance or trigger a request.
4. **Strip media on import** — controls the source transformation for subsequent imports; it is not a publication-time rewrite of the current document.
5. **Include document menu in publication** — controls whether the published reader replica displays the **File submenu only**. More, Search, View, Command and Shortcuts remain available in published readers; authoring-only Edit and metadata controls, import actions and publication-only actions are removed.
6. **Export publishable HTML** — creates a standalone reader replica with authoring controls and import-only actions removed. Its File menu offers exactly the reader-facing export actions: **Copy Markdown**, **Copy rendered text**, **Download .md**, **Export publishable HTML** and **Print / save as PDF**. Document metadata is written to standard head metadata and Open Graph/Twitter/X fields where applicable. The reader-facing **Share** action (More menu) travels with a publication whenever its document has a valid canonical URL.

A preview image embedded as a data URL makes the HTML self-contained, but external social crawlers and link-preview services may require a publicly retrievable HTTP(S) image and may ignore the embedded image. The exported tags do not guarantee a social preview. When no article description is set, the generic Markdown Webbook shell description is removed rather than reused as the document description.

Other actions include **Copy Markdown**, **Copy rendered text**, **Download .md** (the label follows an imported extension such as `.mdx`), **Export standalone HTML**, and **Print / save as PDF**. Both Markdown-out actions — **Copy Markdown** and **Download .md** — embed the document properties from **Edit HTML metadata** (title, author, description, dates and canonical URL) as YAML front matter at the top of the text, so the metadata travels with it however the Markdown leaves the app; a document without properties keeps its original bytes untouched, and re-opening an exported file restores the same properties.

A standalone export contains the reader and current document in one HTML file. If the document retains external media references because stripping was off at import, a browser opening that export may still load those media resources. The application's code and styles themselves do not require runtime CDN requests.

## Compatibility and network behaviour

Optional browser compatibility diagnostics are available for Chromium, Firefox and Playwright WebKit. Playwright WebKit is an engine-level test and is not proof of testing branded Safari. Real Safari and Edge versions require separate manual validation before making a version-specific compatibility claim. The optional diagnostic tests the standalone artifact separately from `file://` and local HTTP; browser storage and clipboard permissions may differ by origin.

The application makes an application-initiated network request only when the user submits an HTTP(S) Markdown URL. Independently, the browser may load media resources retained in a document when **Strip media on import** is off. No account, application backend, analytics or telemetry is used. Clipboard import depends on the browser's Async Clipboard API and its permission/security-context rules; where unavailable or denied, the user receives an error rather than an automatic fallback that bypasses the browser's permission model.
