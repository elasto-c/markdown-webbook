# Markdown Webbook User Guide

This guide explains how to open, read, configure, export and publish Markdown documents with Markdown Webbook. The application runs locally in the browser and stores its preferences on the current device.

## Getting started

1. Obtain `dist/markdown_webbook.html` from the project repository, or build it from source using the instructions in [Development](DEVELOPMENT.md).
2. Open the HTML file in a modern browser. It can be opened directly from disk with `file://`; a web server is not required.
3. From the empty state, choose **Open a Markdown file**, **Paste from clipboard** or **Open from URL**; drag and drop remains available anywhere on the page. The same import routes also remain in the document menu and keyboard shortcuts.
4. Use the reader controls and document menu to navigate, adjust the reading experience, and export or publish the document.

## Importing documents

**Local files.** The file picker and drag-and-drop importer accept `.md`, `.markdown`, `.mdown`, `.mdx` and `.txt` filenames. Text/Markdown MIME types are also accepted. An imported filename and extension are retained so the download label and filename can follow the source document. Files larger than **10 MiB** are rejected before the application reads the complete file; the current document remains open.

**Remote Markdown URLs.** The document menu's **Open from url…** action makes an explicit HTTP(S) request to the address entered by the user. URL imports are restricted to `.md`, `.markdown` and `.mdx` paths. The response is limited to **10 MiB** while it is being consumed; a larger declared or streamed response is cancelled. Requests time out after 30 seconds. While fetching, use **Cancel import**, the close control, the backdrop or <kbd>Esc</kbd> to cancel and return to the reader. A failed, timed-out or cancelled request leaves the current document unchanged and keeps the URL available for retry. This is the application's URL-import network request; it does not run automatically.

**Clipboard and pasted text.** **Paste from clipboard** reads text using `navigator.clipboard.readText()`. The call is made directly inside the click/keyboard gesture so the browser's permission prompt can be shown. Clipboard text and dropped/pasted text are limited to **10 MiB of UTF-8 source** before media preparation and rendering. The browser clipboard API returns the text as a complete string, so that route can only check its size after the browser has supplied it; an oversized value is rejected before further processing. Unsupported, denied, empty and non-text clipboard cases produce an error message rather than a partial import.

All import routes pass the source through the remote-media preparation step before it is rendered and persisted. See [Remote media](#remote-media) below.

## Reading workflow

Once a document is imported, the reader renders it through the inlined
marked + DOMPurify pipeline (CommonMark + GFM: tables, task lists, fenced
code, footnotes-style behaviour, raw-HTML policy) and offers the following
controls:

| Action | How |
|---|---|
| Open a local file | document menu → **Open Markdown file…**, <kbd>Ctrl</kbd>+<kbd>O</kbd>, or drag a `.md`/`.markdown`/`.mdx`/`.txt` file onto the page |
| Open from a url | document menu → **Open from url…** — fetches a `.md`, `.markdown` or `.mdx` file straight from a web address (a network call made only when you trigger it) |
| Paste from clipboard | document menu → **Paste from clipboard** or <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> — renders the most recent clipboard text with a success toast; clipboards that hold no text (an image, a file), empty clipboards and denied permission each surface a specific error toast, never a broken render |
| Table of contents | <kbd>T</kbd> or the contents button — nested headings with scrollspy |
| Command palette | <kbd>Ctrl</kbd>/<kbd>Cmd</kbd> + <kbd>K</kbd> — jump to headings, run actions |
| Search the document | <kbd>/</kbd> or <kbd>Ctrl</kbd>+<kbd>F</kbd> — with next/previous match navigation. Find highlights at most 2,000 matches; a `+` on the count means additional matches exist beyond that limit |
| Shortcut map | <kbd>?</kbd> — the full keyboard reference |
| Reading settings | <kbd>Aa</kbd> button — theme (light/dark), typeface (serif/sans), text size, measure (line width), line-height (S/M/L), header accent |
| Code blocks | per-block **COLLAPSE** (88 px fading window) and **WRAP** toggles, plus line numbers |
| Tables | columns hold a single line until they would exceed half the container (`--wb-col-cap`, container-query math), then wrap; a genuinely unbreakable line pans a complete table. When a table is wider than its container, its scroll region becomes keyboard-focusable and announces **Scrollable table**; a subtle edge cue indicates additional columns even in browsers without scroll-driven animation support. Touch swipe, keyboard scrolling and mouse drag are supported |
| Task lists | checkboxes are live — ticking one persists per document |
| Panels | the contents drawer and the search layer are mutually exclusive — opening one dismisses the other |
| Images | click to open the lightbox — the preview fills the viewport's safe area with `object-fit: contain`, never touches an edge, and the floating close button never overlaps the image. **Interactive zoom** (zero dependencies): mouse wheel and trackpad pinch zoom in smooth exponential steps anchored at the cursor, two-finger pinch and single-finger drag pan on mobile — all on one composited `translate3d + scale` transform, clamped to 1×–5× with the image never pannable off-screen, snapping back home at 1×. Dismissal: <kbd>Esc</kbd>, the close button, or a click on the backdrop around the image |
| Remote media | document menu → **Strip remote media** (default off): **off** passes remote media through untouched — every `https://` image, video and audio url renders from its source and survives into every export, exactly as the author wrote it. **on** runs a privacy pass over the source BEFORE it is rendered or stored: image, video and audio constructs are removed (markdown images incl. reference/shorthand forms and linked badges, raw HTML `video`/`audio`/`picture` with their content, `img`/`source`/`track` tags), so the document reads and exports as pure local text. Links, text and code survive, and examples inside code fences, code spans and indented blocks are structurally protected — which urls count as media is decided by the construct they appear in, never by extension. The decision is applied at import time across all four import routes (file picker, drag & drop, Open from url…, Paste from clipboard) and remembered on this device |
| Progress | slim bottom progress bar tracks reading position |

**Raw HTML policy** is a reading setting (`Raw HTML: Sanitise / Strip`). It
decides what happens to inline HTML in the source: sanitised through
DOMPurify and rendered, or stripped to plain text. The choice is remembered
per document.

**Printing** (Document menu → *Print / save as PDF*, or <kbd>Ctrl</kbd>+<kbd>P</kbd>)
preserves your reading settings — theme colours, typeface, measure and page
margins are reproduced on paper with full-bleed themed backgrounds, and wide
tables/code relax their on-screen constraints so nothing is clipped.

Settings and per-document preferences persist per browser under the `mdwb:*` `localStorage` namespace. When a browser blocks storage or a write fails, applicable changes can still take effect for the current session; Markdown Webbook reports that the change could not be saved for a later session. The reader remains usable without durable preference storage.

**Feedback.** Short confirmations disappear after a brief interval. Recoverable errors stay visible longer. Important storage warnings remain until dismissed with the **Dismiss notification** button; they do not move keyboard focus when they appear.

## Publishing workflow

The Document menu (the file icon in the toolbar) carries the publishing
pipeline, in menu order:

1. **Edit HTML metadata** — an iOS-style grouped dialog captures the
   publication's **Title**, **Author** and **Description** (grouped in its
   own menu section just below *Print / save as PDF*). These are written
   into the exported file's `<head>` (title tag, author meta, description
   meta), and saving is an exact capture: a field left empty clears its
   entry — the title then reads as **Untitled** — while a captured title is
   applied everywhere the document is named (toolbar, footer, browser tab,
   the form's own placeholder, download naming and every export) and
   survives a refresh.
2. **Strip remote media** — the import-time media switch described
   above; it shapes what the exported editions contain.
3. **Include document menu in publication** — a toggle that decides whether
   the exported edition shows the document button and menu at all. Off (the
   default posture for a publication) hides both entirely.
4. **Export publishable HTML** — produces an **exact 1:1 replica** of the
   Markdown Webbook itself: same markup, styles, runtime, reading settings,
   code/table/print behaviour. Exactly seven authoring exceptions are
   removed from the replica's document menu — *Open Markdown file…*, *Open
   from url…*, *Paste from clipboard*, *Edit HTML metadata*, *Export
   publishable HTML*, the *Strip remote media* switch and the
   *Include document menu in publication* switch — so a publication never
   carries a file-open, clipboard-paste, network-fetch or metadata entry
   point. The open-file (<kbd>Ctrl</kbd>+<kbd>O</kbd>), paste-from-clipboard
   (<kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>) and
   document-menu shortcut entries are removed from its Help panel **and**
   its key listeners. The metadata you entered in step 1 is embedded in
   the head.
5. Share the exported file. It is a standalone publication: self-contained,
   offline, and carrying no authoring tools.

Other export routes in the same menu: **Copy Markdown**, **Copy rendered
text**, **Download .md** (the label follows the imported file's extension —
an `.mdx` import reads **Download .mdx** and downloads exactly the file that
was imported), **Export standalone HTML** (reader shell with the current
document embedded), and **Print / save as PDF**. Imports arrive through
**Open Markdown file…**, **Open from url…**, **Paste from clipboard** or
drag & drop — and every import passes through the media pipeline described
above before it renders.

## Compatibility and network behaviour

Modern Chromium, Firefox, Safari and Edge. Works from `file://` or any static
host. No network access is required except where you ask for it: the
**Open from url…** fetch requests exactly the address you type. Remote media
inside imported documents is loaded the way the browser loads any image —
only when *Strip remote media* is off, and never re-fetched or converted by
the app itself. **Paste from clipboard** uses the browser's async clipboard
API (`navigator.clipboard.readText()`, invoked directly inside the click or
keystroke so the native permission prompt can appear) — most browsers ask
for permission on first use, and a denied prompt, a prompt dismissal or a
clipboard holding no text surfaces a clear error toast rather than a broken
import. **Lightbox zoom/pan** is built entirely on standard primitives —
Pointer Events, `wheel` (with its `ctrlKey` trackpad-pinch encoding),
`touch-action: none` and composited CSS transforms — with no library and no
polyfills; browsers without Pointer Events simply keep the click-to-view
lightbox without the gestures. Nothing else ever leaves the device.
