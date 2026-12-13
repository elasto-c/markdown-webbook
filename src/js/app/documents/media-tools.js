/* Import-time remote-media stripping and source preparation
 * Dependencies: markdown/engine.js, persistence/storage.js and shared application constants.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ================= Remote media pipeline (1.8.1, simplified 1.8.6) ====
       A load-time media pass for every document obtained from a local
       file, a url, the clipboard or dragged text, driven by the
       "Strip remote media" doc-menu switch (default off):

         off (default) — the source passes through COMPLETELY untouched:
               remote media links render, read and export exactly as the
               author wrote them. No network fetching, no Data URI
               conversion, no rewriting of any kind happens.
         on — the media-stripping source pass (stripMedia) removes media
               constructs from the source BEFORE it is rendered or
               stored: markdown images (inline/angle-url/reference/
               shorthand-resolved, linked badge pattern), raw HTML
               video/audio/picture (paired + content) and img/source/
               track. Links, text and code survive (maskCode masks
               fences + inline code spans first, tidyBlank collapses
               blank runs); shorthand images are removed only when a
               definition resolves them (a literal ![word] text stays);
               image-only reference defs are removed, defs shared with
               link usage kept.

       Which urls count as media is decided by STRUCTURE (the construct
       the url appears in), never by extension. Because the pass runs
       over the source with code masked out, examples documented inside
       code fences, spans or indented blocks are structurally protected —
       never pattern-matched.

       The Data URI embedding engine that shared this module from 1.8.1
       through 1.8.5 (fetch-based, then canvas-capture based) is gone:
       its transport was bound by the browser's cross-origin rules — a
       server without an Access-Control-Allow-Origin header blocked
       programmatic byte access from file:// and localhost alike — and
       the privacy story is clearer as a pure strip. Sanitisation
       reverted with it: every data: uri is blocked again (see
       Sanitizer.SAFE_URI), so no media payload can smuggle itself
       through the url allow-list.

       prepare() is the single entry point used by every import path.
       Contract: ALWAYS resolves with a string, never rejects — a broken
       document must never break an import. */

    const MediaTools = {
        stripEnabled: false,

        init: function () {
            MediaTools.stripEnabled =
                Storage.getJSON("stripMedia", false) === true;
            /* The embedding feature is gone; its persisted switch is
               deleted, not kept hidden (remove, don't hide). */
            try {
                localStorage.removeItem(LS_PREFIX + "embedMedia");
            } catch (e) {}
        },

        state: function () {
            return { strip: MediaTools.stripEnabled };
        },

        setStrip: function (on) {
            MediaTools.stripEnabled = !!on;
            return Storage.setJSON("stripMedia", MediaTools.stripEnabled);
        },

        prepare: function (md) {
            const text = String(md == null ? "" : md);
            if (!MediaTools.stripEnabled) return Promise.resolve(text);
            try {
                return Promise.resolve(MediaTools.stripMedia(text));
            } catch (e) {
                /* Defensive floor: stripping must never break an import. */
                return Promise.resolve(text);
            }
        },

        /* ---------- CommonMark-aware source protection ---------- */

        maskCode: function (text) {
            return MarkdownSource.maskCode(text);
        },

        unmaskCode: function (text, stash) {
            return MarkdownSource.unmaskCode(text, stash);
        },

        tidyBlank: function (text) {
            return text.replace(/\n{3,}/g, "\n\n");
        },

        normLabel: function (label) {
            return String(label).trim().replace(/\\([\\!"#$%&'()*+,\-./:;<=>?@\[\]^_`{|}~])/g, "$1").replace(/\s+/g, " ").toLowerCase();
        },

        isEscaped: function (text, index) {
            return MarkdownSource.isEscaped(text, index);
        },

        findBracketEnd: function (text, start) {
            if (text.charAt(start) !== "[") return -1;
            var depth = 0;
            for (var i = start; i < text.length; i++) {
                var ch = text.charAt(i);
                if (ch === "\\") { i++; continue; }
                if (ch === "[") depth++;
                else if (ch === "]") {
                    depth--;
                    if (!depth) return i;
                }
            }
            return -1;
        },

        parseInlineDestination: function (text, open) {
            if (text.charAt(open) !== "(") return null;
            var i = open + 1;
            while (/[ \t\r\n]/.test(text.charAt(i))) i++;
            if (text.charAt(i) === "<") {
                i++;
                var closeAngle = -1;
                for (; i < text.length; i++) {
                    if (text.charAt(i) === "\\") { i++; continue; }
                    if (text.charAt(i) === ">") { closeAngle = i; break; }
                    if (text.charAt(i) === "\n" || text.charAt(i) === "\r") return null;
                }
                if (closeAngle < 0) return null;
                i = closeAngle + 1;
                while (/[ \t\r\n]/.test(text.charAt(i))) i++;
                if (text.charAt(i) === ")") return { end: i + 1 };
                var titleOpen = text.charAt(i);
                if (titleOpen === '"' || titleOpen === "'" || titleOpen === "(") {
                    var titleClose = titleOpen === "(" ? ")" : titleOpen;
                    i++;
                    for (; i < text.length; i++) {
                        if (text.charAt(i) === "\\") { i++; continue; }
                        if (text.charAt(i) === titleClose) break;
                    }
                    if (i >= text.length) return null;
                    i++;
                    while (/[ \t\r\n]/.test(text.charAt(i))) i++;
                    return text.charAt(i) === ")" ? { end: i + 1 } : null;
                }
                return null;
            }

            var depth = 0;
            for (; i < text.length; i++) {
                var ch = text.charAt(i);
                if (ch === "\\") { i++; continue; }
                if (ch === "(" ) { depth++; continue; }
                if (ch === ")") {
                    if (depth) { depth--; continue; }
                    return { end: i + 1 };
                }
                if (/\s/.test(ch) && depth === 0) {
                    while (/[ \t\r\n]/.test(text.charAt(i))) i++;
                    var q = text.charAt(i);
                    if (q === '"' || q === "'" || q === "(") {
                        var endChar = q === "(" ? ")" : q;
                        i++;
                        for (; i < text.length; i++) {
                            if (text.charAt(i) === "\\") { i++; continue; }
                            if (text.charAt(i) === endChar) break;
                        }
                        if (i >= text.length) return null;
                        i++;
                        while (/[ \t\r\n]/.test(text.charAt(i))) i++;
                        return text.charAt(i) === ")" ? { end: i + 1 } : null;
                    }
                    return null;
                }
            }
            return null;
        },

        parseImageAt: function (text, start, definitions) {
            if (text.slice(start, start + 2) !== "![" || this.isEscaped(text, start)) return null;
            var altEnd = this.findBracketEnd(text, start + 1);
            if (altEnd < 0) return null;
            var alt = text.slice(start + 2, altEnd);
            var next = altEnd + 1;
            if (text.charAt(next) === "(") {
                var destination = this.parseInlineDestination(text, next);
                if (!destination) return null;
                return { start: start, end: destination.end, label: null, kind: "inline" };
            }
            if (text.charAt(next) === "[") {
                var refEnd = this.findBracketEnd(text, next);
                if (refEnd < 0) return null;
                var label = text.slice(next + 1, refEnd) || alt;
                var key = this.normLabel(label);
                if (!definitions.has(key)) return null;
                return { start: start, end: refEnd + 1, label: key, kind: "reference" };
            }
            var shortcut = this.normLabel(alt);
            if (definitions.has(shortcut))
                return { start: start, end: altEnd + 1, label: shortcut, kind: "reference" };
            return null;
        },

        definitionLabel: function (line) {
            /* Definitions are block-level Markdown and may sit inside a
               blockquote. Inspect the same container-stripped line view as
               the code-context scanner, without changing the source line. */
            var view = MarkdownSource._blockView(line).text;
            var indent = /^ {0,3}/.exec(view);
            var start = indent ? indent[0].length : 0;
            if (view.charAt(start) !== "[") return null;
            var end = MediaTools.findBracketEnd(view, start);
            if (end < 0 || view.charAt(end + 1) !== ":") return null;
            return view.slice(start + 1, end);
        },

        collectDefinitions: function (text) {
            var definitions = new Set();
            MarkdownSource._lines(text).forEach(function (line) {
                var label = MediaTools.definitionLabel(line.content);
                if (label != null) definitions.add(MediaTools.normLabel(label));
            });
            return definitions;
        },

        removeMarkdownImages: function (text) {
            var definitions = MediaTools.collectDefinitions(text);
            var removals = [];
            var imageLabels = new Set();
            for (var i = 0; i < text.length - 1; i++) {
                if (text.charAt(i) !== "!" || text.charAt(i + 1) !== "[" || MediaTools.isEscaped(text, i)) continue;
                var image = MediaTools.parseImageAt(text, i, definitions);
                if (!image) continue;
                if (image.label) imageLabels.add(image.label);

                /* A linked image/badge is one semantic media construct: remove
                   its enclosing link as well, without consuming neighbouring text. */
                if (i > 0 && text.charAt(i - 1) === "[" && !MediaTools.isEscaped(text, i - 1)) {
                    var outerEnd = MediaTools.findBracketEnd(text, i - 1);
                    if (outerEnd === image.end) {
                        if (text.charAt(outerEnd + 1) === "(") {
                            var outerDest = MediaTools.parseInlineDestination(text, outerEnd + 1);
                            if (outerDest) {
                                removals.push({ start: i - 1, end: outerDest.end });
                                i = outerDest.end - 1;
                                continue;
                            }
                        } else if (text.charAt(outerEnd + 1) === "[") {
                            var outerRefEnd = MediaTools.findBracketEnd(text, outerEnd + 1);
                            if (outerRefEnd >= 0) {
                                var outerLabel = text.slice(outerEnd + 2, outerRefEnd) || text.slice(i + 1, outerEnd);
                                if (definitions.has(MediaTools.normLabel(outerLabel))) {
                                    removals.push({ start: i - 1, end: outerRefEnd + 1 });
                                    i = outerRefEnd;
                                    continue;
                                }
                            }
                        }
                    }
                }
                removals.push({ start: image.start, end: image.end });
                i = image.end - 1;
            }

            /* Rebuild once from ordered source ranges. Repeated slice/concat
               per image copied the remaining document for every removal,
               turning image-heavy books into quadratic work. */
            removals.sort(function (a, b) { return a.start - b.start; });
            if (removals.length) {
                var rebuilt = "";
                var cursor = 0;
                removals.forEach(function (range) {
                    if (range.start < cursor) return;
                    rebuilt += text.slice(cursor, range.start);
                    cursor = range.end;
                });
                text = rebuilt + text.slice(cursor);
            }

            /* Definitions referenced by ordinary links remain available even
               when the same label was also used by an image. */
            var linkLabels = new Set();
            for (var p = 0; p < text.length; p++) {
                if (text.charAt(p) !== "[" || (p > 0 && text.charAt(p - 1) === "!") || MediaTools.isEscaped(text, p)) continue;
                var close = MediaTools.findBracketEnd(text, p);
                if (close < 0) continue;
                var label = text.slice(p + 1, close);
                if (!label.trim()) { p = close; continue; }
                var lineStart = text.lastIndexOf("\n", p - 1) + 1;
                var linePrefix = text.slice(lineStart, p);
                if (/^ {0,3}$/.test(MarkdownSource._blockView(linePrefix).text) &&
                    /^[ \t]*:/.test(text.slice(close + 1))) {
                    /* A root-level or blockquoted reference definition is
                       not a shortcut-link use. */
                    p = close;
                    continue;
                }
                if (text.charAt(close + 1) === "[") {
                    var refClose = MediaTools.findBracketEnd(text, close + 1);
                    if (refClose >= 0) {
                        linkLabels.add(MediaTools.normLabel(text.slice(close + 2, refClose) || label));
                        p = refClose;
                        continue;
                    }
                }
                var key = MediaTools.normLabel(label);
                if (definitions.has(key)) linkLabels.add(key);
                p = close;
            }
            var definitionRemovals = [];
            MarkdownSource._lines(text).forEach(function (line) {
                var label = MediaTools.definitionLabel(line.content);
                if (label == null) return;
                var key = MediaTools.normLabel(label);
                if (imageLabels.has(key) && !linkLabels.has(key))
                    definitionRemovals.push({ start: line.start, end: line.end });
            });
            if (definitionRemovals.length) {
                var withoutDefinitions = "";
                var definitionCursor = 0;
                definitionRemovals.forEach(function (range) {
                    withoutDefinitions += text.slice(definitionCursor, range.start);
                    definitionCursor = range.end;
                });
                text = withoutDefinitions + text.slice(definitionCursor);
            }
            return text;
        },

        /* Pure source-to-source rewrite. Code contexts are masked once with
           the shared scanner, transformed as Markdown/HTML syntax, then
           restored byte-for-byte. */
        stripMedia: function (md) {
            var masked = MarkdownSource.maskCode(md == null ? "" : md);
            var s = MediaTools.removeMarkdownImages(masked.text);

            /* Raw HTML media: paired containers with content, then remaining
               void/self-closing media tags. This runs only outside code. */
            s = s.replace(/<(video|audio|picture)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
            s = s.replace(/<\/?(?:video|audio|picture)\b[^>]*\/?>/gi, "");
            s = s.replace(/<(?:img|source|track)\b[^>]*\/?>/gi, "");

            /* Collapse excess spacing only in transformed prose. Doing this
               after unmasking would rewrite blank lines inside literal code. */
            return MarkdownSource.unmaskCode(
                MediaTools.tidyBlank(s),
                masked.stash,
            );
        },
    };
