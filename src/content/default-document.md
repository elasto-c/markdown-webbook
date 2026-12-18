
---
title: Welcome to the Markdown Webbook
author: Markdown Webbook
lang: en
---

# Welcome to the Markdown Webbook

This file is a **portable Markdown reader and publisher**. It is one HTML
file with no application server, account or installation step. Reading,
rendering and publishing happen locally in your browser. **Open from url…**
makes an application network request only when you submit an address.
Separately, when media in a document is left intact, your browser may load
that media from its original host during normal page rendering. The
**Strip media on import** setting controls whether supported embedded media
constructs are removed before an imported document is rendered. This
welcome book is embedded in this HTML file and doubles as the manual.

## Get a document in

There are a few ways to load a book:

1. Choose **More → File → Open Markdown file…** (or press
   <kbd>Ctrl</kbd>+<kbd>O</kbd>) and pick a `.md`, `.markdown`, `.mdown`,
   `.mdx` or `.txt` file.
2. Drag a supported Markdown/text file anywhere onto this page.
3. Choose **Open from url…** in the document menu to fetch an HTTP(S)
   Markdown address. `.md`, `.markdown` and `.mdx` suffixes are accepted;
   extensionless URL paths are accepted too.
4. Choose **Paste from clipboard** — or press
   <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> — to render
   whatever Markdown text you last copied, with a toast confirming the
   outcome; no file needed.

## What Markdown Webbook remembers

This HTML file contains an embedded welcome document, which is the content
that opens when you reopen this copy. In a reader shell without an embedded
document, Markdown Webbook can restore the last ordinary document it
successfully saved in this browser's local storage. It keeps one current
record, not a document library or recent-history list. If a document save
fails, the current session remains readable, but a refresh may lose that
unsaved document. The app will show a warning rather than claim it was saved.

Reader position is kept in the current tab session where browser
`sessionStorage` is available; it is not a durable bookmark across new tab
sessions. Reader settings and per-document preferences are stored locally
where the browser permits. Changes that could not be saved are available
only for the current session.

### Media on import

The document menu's **Strip media on import** setting is off by default.
When off, supported media constructs remain in the source; the browser may
load image, audio or video resources from their original URLs or relative
paths while rendering. When on, supported embedded media constructs are
removed before the source is rendered and stored. The rule is based on
Markdown/HTML syntax, not the destination host, so supported relative/local
media paths are removed too. Ordinary links, prose and protected code
examples remain. The choice is applied to subsequent imports and is stored
locally when browser storage is available.

## What the reader supports

The engine targets **CommonMark with GitHub Flavored Markdown extensions**:
tables (with alignment), task lists, strikethrough, autolinks and reference
links all render the way your readers expect.

### Text and structure

> Blockquotes can contain **formatted** text.
> > They can even nest.

- Nested lists work
  - like this
    - at any depth
- with `inline code`, *emphasis*, **strong**, and ~~strikethrough~~
- and entities such as © — no more raw `&copy;` text

1. Ordered lists
2. keep their numbers
   - and can nest

### Task lists

- [x] Render task lists correctly
- [ ] Try opening your own `.md` file
- [ ] Adjust the reading settings in **More → View**
- [ ] Search the page with <kbd>/</kbd>
- [ ] Export or print it once you are done

These checkboxes are **live**: tick one and its state is saved per document
when browser storage is available. If a write fails, the tick remains usable
in the current session but is not guaranteed to survive a reload. The
Markdown source itself is never modified.

### Tables

| Feature | Supported | Notes |
|:------- |:---------:|------:|
| Alignment | yes | colons in the delimiter row are honoured |
| Empty cells | yes | |
| Wide tables | yes | an overflow cue appears when needed; the scroll region is keyboard-focusable, and supports touch, keyboard scrolling and mouse drag |

### Code

Fenced code is syntax-highlighted for common languages, keeps its language
label, and counts its lines in a slim gutter. Long lines **wrap by default**,
and each block carries its own **Collapse** and **Wrap** controls beside
Copy — fold a long block down to a one-glance window, or flip one block to
horizontal scrolling without touching the others:

```js
// fenced blocks are safe and copyable
const greeting = "hello webbook";
console.log(greeting);
```

```c++
// even languages with a plus sign
#include <iostream>
int main() { return 0; }
```

```bash
# and shell sessions
git log --oneline | head -5
```

### Images, GIFs and videos

Click any image or video (never one inside a link) to open the media
viewer. Every image, GIF and video in the document is one collection in
reading order: <kbd>←</kbd>/<kbd>→</kbd>, the side pills or a
horizontal swipe step through it, and the padded counter shows where you
are. The glass-pill chrome — close, counter, **Find on page** (it
scrolls the document back to the original with a golden highlight), the
information panel, 1:1 native size and download — hides on a single tap
or <kbd>H</kbd>. A double-tap zooms at the tapped point, a pinch or a
trackpad wheel zooms between 1× and 4×, a zoomed image pans by mouse
drag or with the arrow keys, and a vertical swipe dismisses. Videos play
in their native player, which owns every gesture while active;
<kbd>Home</kbd>/<kbd>End</kbd> jump to the ends of the collection,
<kbd>+</kbd>/<kbd>−</kbd>/<kbd>0</kbd> zoom, <kbd>D</kbd> downloads, and
<kbd>Esc</kbd> closes the information panel before the viewer. The
information panel lists type, format, dimensions, duration, alt text,
title, host and filename. Image syntax with a video destination (an
`.mp4` or `.webm` file, or a video data URI) renders as a native video
player. Linked badge images are left alone so their links keep working.

## Navigating long documents

- The **table of contents** (outline button, top left) is a nested outline
  that tracks your position as you scroll — or press <kbd>T</kbd> to toggle it.
  Each branch folds on its own, a header control folds them all at once, and
  long labels ellipsize on one line — the outline renders identically on a
  phone, a tablet and a desktop. On a large screen you can also drag the
  drawer's right edge to widen it, or nudge it with the arrow keys once
  focused.
- A thin **progress bar** tagged to the toolbar's bottom edge shows how far
  through the book you are, and a **back-to-top** button appears once you
  have scrolled deep.
- The **command palette** (<kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>K</kbd>) jumps
  to any section or runs any action from the keyboard.
- Every heading offers a ¶ permalink on hover, so deep links are one click
  away.
- The browser **back button** follows normal browser history. Reading
  position may be restored after a refresh in the same tab session when
  `sessionStorage` is available; it is not a durable bookmark or a new-tab
  reading-history feature.
- If you arrive via a deep link such as
  [jump to the top](#welcome-to-the-markdown-webbook), the reader lands you
  in the right place.
- Press <kbd>Esc</kbd> to close the table of contents.

## Reading comfortably

Press **More → View** for the reading settings:

- **Theme** — Light, Dark, or Auto (follows your system setting).
- **Auto-hide Toolbar** — off by default; when on, the toolbar slides away
  while you read down and returns on the way up.
- **Size** — three text sizes.
- **Line height** — three spacing options: S, M and L.
- **Width** — the reading column defaults to a comfortable 68 characters.
- **Text align** — Left, Centre or Justify, applied to prose only.
- **Typeface** — sans-serif or a classic serif for book-like reading.
- **Raw HTML** — Sanitise (the default) or Strip raw HTML from the source.
- **Header accent** — an optional pastel tint for every heading: none, blue,
  orange, yellow or green.

Choices are stored on this device when browser storage is available and
applied without re-rendering the page. If storage rejects a write, the
setting can remain active for the current session but is not durably saved. Code blocks wrap long lines by default — each block's own **Wrap**
toggle switches it to horizontal scrolling — and every block has a copy
button with a visible confirmation. Tables keep to the reading column:
long cell content wraps instead of stretching the page.

## Finding things

Press <kbd>/</kbd> (or the search button) and a focused search layer opens
right beneath the toolbar: every match is highlighted, the counter shows
where you are, and a `+` after 2,000 indicates that additional matches exist
beyond the safety limit. <kbd>Enter</kbd> / <kbd>Shift+Enter</kbd> step through
available matches. <kbd>Esc</kbd> closes it and restores the text.

For everything else there is the **command palette**
(<kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>K</kbd>): jump to any section or run any
action — open, export, theme, settings — without touching the mouse. Press
<kbd>?</kbd> for the full keyboard map.

## Getting work out

The **document menu** (toolbar, left) holds the export suite. Copying,
export generation and publication assembly happen locally. A document that
retains embedded remote-media references may still cause the browser to load
those resources when the exported HTML is opened:

- **Copy Markdown** — the raw source, ready to paste anywhere.
- **Copy rendered text** — the formatted document as plain text.
- **Download .md** — the source as a file. The label follows the imported
  file's extension: a `.mdx` import reads **Download .mdx** and downloads
  exactly the file you brought in.
- **Export standalone HTML** — this entire reader, with the current document
  baked in, as one portable file you can share or archive.
- **Export publishable HTML** — an exact replica of this entire reader with
  the current document baked in, ready to share or host. A handful of
  authoring tools never travel with a publication: "Open Markdown file…",
  "Open from url…", "Paste from clipboard", "Edit HTML metadata" and
  "Export publishable HTML" are removed from its document menu, and the
  "Strip media on import" and "Include document menu in publication"
  switches are gone, so a publication never carries an import, network or
  metadata entry point. The open-file (Ctrl+O), paste-from-clipboard
  (Ctrl/Cmd+Shift+V) and document-menu rows disappear from its shortcut
  map and key listeners. Everything else —
  reading settings, search, the outline, printing — behaves exactly as it
  does here.
- **Print / save as PDF** — paper follows your reading settings (theme,
  size, width, typeface, header accent), right down to the page margins,
  with external links expanded so URLs survive on paper.

**Edit HTML metadata** fills in the page title, author, description,
publication and modified dates, canonical URL, social preview image and a
document favicon (PNG, JPEG, WebP or ICO up to 64 KiB, stored locally)
written into the exported head — the reader's tab icon follows the
document, and standalone and publishable exports carry it. Saving captures the form exactly as shown:
an empty field clears its entry, an emptied title reads as *Untitled*, and
a captured title is applied everywhere the document is named — the
toolbar, the footer, the browser tab, the form's own placeholder and the
downloads — and it is stored locally when browser storage permits. The **Include document menu in
publication** switch decides whether the published replica shows the
document button and its menu at all — on, it reads like this app; off, the
button and menu are hidden entirely.

## Under the hood

Everything you paste or open is treated as **untrusted input**: rendered
HTML is sanitised, dangerous URL schemes are stripped, and external links
open safely. Rather see pure Markdown output? **More → View → Raw HTML**
switches between Sanitise and Strip. The whole application — parser,
reader, and this sample book — lives in this single file, so you can email
it, archive it, or open it from removable storage without installing an app.

*Happy reading.*
        