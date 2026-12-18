/* Markdown, text and standalone HTML export operations
 * Dependencies: documents/source.js and the application UI at call time.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ============================ Exporter (R5, R14) ======================= */

    var Exporter = {
        copyText: function (text, okMsg) {
            function finish(ok) {
                if (ok) UI.toast(okMsg || "Copied");
                else
                    UI.toast(
                        "Copy failed — your browser blocked clipboard access",
                        true,
                    );
            }
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard
                    .writeText(text)
                    .then(function () {
                        finish(true);
                    })
                    .catch(function () {
                        finish(Exporter.fallbackCopy(text));
                    });
            } else {
                finish(Exporter.fallbackCopy(text));
            }
        },

        fallbackCopy: function (text) {
            try {
                var ta = document.createElement("textarea");
                ta.value = text;
                ta.setAttribute("readonly", "");
                ta.style.cssText =
                    "position:fixed;top:-1000px;left:-1000px;opacity:0";
                document.body.appendChild(ta);
                ta.select();
                ta.setSelectionRange(0, text.length);
                var ok = document.execCommand("copy");
                document.body.removeChild(ta);
                return ok;
            } catch (e) {
                return false;
            }
        },

        /* Copy the rendered document as plain text (R14). Uses innerText where
           the browser provides real line breaks, textContent otherwise. */
        renderedText: function () {
            if (!App.current || !App.dom) return "";
            var el = App.dom.content;
            var t = null;
            try {
                t = el.innerText;
            } catch (e) {
                t = null;
            }
            if (typeof t !== "string" || !t) t = el.textContent || "";
            return t.replace(/\n{3,}/g, "\n\n").trim();
        },

        fileStem: function () {
            if (!App.current) return "document";
            /* Downloads are named after the effective title — the captured
               one when metadata was saved (1.8.2). */
            return (
                Meta.effectiveMeta()
                    .title.toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/^-+|-+$/g, "")
                    .slice(0, 60) || "document"
            );
        },

        /* R14: the entire reader + current document as one standalone HTML
           file. The pristine boot DOM was captured before any mutation; the
           sample-embed script block is swapped for a JSON payload (all "<"
           escaped) so the exported file can never be broken by its content. */
        buildStandalone: function (doc) {
            if (!doc || !App.bootHTML) return null;
            var embed =
                "<script>window.MDWB_EMBED = " +
                Source.embedPayload(doc.source) +
                "<\/script>";
            var re = /<script id="markdown-source" type="text\/markdown">[\s\S]*?<\/script>/i;
            var html = re.test(App.bootHTML)
                ? App.bootHTML.replace(re, function () {
                      return embed;
                  })
                : App.bootHTML.replace(/<\/body>/i, function () {
                      /* Function form: a string replacement would interpret
                         $-patterns found in the user's document. */
                      return embed + "</body>";
                  });
            /* The document's own favicon travels with the export (1.9.5):
               the boot snapshot's icon link swaps its href for the
               document's data URL. The link markup is our own shell, so
               the attribute order (rel, then href) is stable through the
               minifier; the function form keeps $-patterns literal. */
            var favicon = "";
            try {
                favicon = String(Meta.effectiveMeta(doc).favicon || "");
            } catch (e) {
                favicon = "";
            }
            if (favicon && Meta.isSafeFaviconDataUrl(favicon)) {
                html = html.replace(
                    /(<link\b[^>]*\brel="icon"[^>]*\bhref=")[^"]*(")/i,
                    function (all, before, after) {
                        return before + favicon + after;
                    },
                );
            }
            return html;
        },

        exportHTML: function () {
            if (!App.current) return;
            var html = Exporter.buildStandalone(App.current);
            if (!html) {
                UI.toast("Export failed — could not capture the page", true);
                return;
            }
            try {
                Exporter.downloadBlob(
                    html,
                    Exporter.fileStem() + ".html",
                    "text/html;charset=utf-8",
                );
                UI.toast("Standalone HTML exported");
            } catch (e) {
                UI.toast("Export failed", true);
            }
        },

        /* Publication export: a real web document built from state by the
           Publication renderer — not a screenshot of the reader. */
        exportPublication: function () {
            if (!App.current) return;
            var html = Publication.build(App.current);
            if (!html) {
                UI.toast("Export failed — nothing to publish", true);
                return;
            }
            try {
                Exporter.downloadBlob(
                    html,
                    Exporter.fileStem() + ".publish.html",
                    "text/html;charset=utf-8",
                );
                UI.toast("Publishable HTML exported");
            } catch (e) {
                UI.toast("Export failed", true);
            }
        },

        downloadBlob: function (text, filename, mime) {
            var blob = new Blob([text], { type: mime });
            var url = URL.createObjectURL(blob);
            var a = document.createElement("a");
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(function () {
                URL.revokeObjectURL(url);
            }, 1000);
        },

        /* Extension-aware download naming (1.8.0): an imported .mdx file
           downloads exactly as it was imported — original name, original
           extension, untouched content. Everything else keeps the classic
           "<title-slug>.md" behaviour. */
        downloadExt: function () {
            return App.current && App.current.fileExt === "mdx" ? "mdx" : "md";
        },

        downloadName: function () {
            if (!App.current) return "document.md";
            if (
                Exporter.downloadExt() === "mdx" &&
                App.current.fileName
            )
                return App.current.fileName;
            return Exporter.fileStem() + "." + Exporter.downloadExt();
        },

        downloadLabel: function () {
            return "Download ." + Exporter.downloadExt();
        },

        /* Document properties travel with the file (1.9.3): Download .md
           embeds the effective metadata — editor values override, with the
           document's own front matter and heading-derived title as
           fallbacks — as a YAML front-matter block. Values are written in
           JSON form (a YAML double-quoted scalar or flow sequence), so
           quoting and escaping can never break the block; re-importing
           strips and restores it (Parser.splitFrontmatter +
           App.resolveMeta). Keys the app does not manage (e.g. lang) are
           carried over from the source block verbatim, and a document
           with nothing to embed downloads with its original bytes
           untouched. */
        FRONTMATTER_KEYS: ["title", "description", "author", "date", "modified", "canonical"],

        frontmatter: function (rawOriginal, fileMeta) {
            var meta = Meta.effectiveMeta();
            var lines = [];
            /* Only a title the user actually provided travels with the file
               — one saved in the editor or read from the source's own front
               matter. The heading-derived fallback is document content, not
               a property, so a document without metadata downloads with its
               original bytes untouched. */
            var userTitle = Meta.has(Meta.docMeta(), "title") ||
                !!(fileMeta && fileMeta.title);
            if (userTitle && meta.title && meta.title !== "Untitled")
                lines.push("title: " + JSON.stringify(meta.title));
            if (meta.description)
                lines.push("description: " + JSON.stringify(meta.description));
            var authors = Meta.authors(meta.author);
            if (authors.length === 1)
                lines.push("author: " + JSON.stringify(authors[0]));
            else if (authors.length > 1)
                lines.push("author: " + JSON.stringify(authors));
            if (meta.date) lines.push("date: " + JSON.stringify(meta.date));
            if (meta.modified)
                lines.push("modified: " + JSON.stringify(meta.modified));
            if (meta.canonical)
                lines.push("canonical: " + JSON.stringify(meta.canonical));
            /* Preserve front-matter keys the app does not manage so a
               round-trip never drops data the source file carried. */
            if (rawOriginal) {
                rawOriginal.split("\n").forEach(function (line) {
                    var i = line.indexOf(":");
                    if (i <= 0) return;
                    var key = line.slice(0, i).trim().toLowerCase();
                    var value = line.slice(i + 1).trim();
                    if (!key || !value) return;
                    if (Exporter.FRONTMATTER_KEYS.indexOf(key) !== -1) return;
                    lines.push(key + ": " + value);
                });
            }
            if (!lines.length) return "";
            return "---\n" + lines.join("\n") + "\n---\n";
        },

        /* The Markdown-out text: the source with the effective metadata
           embedded as its front-matter block (1.9.4 refinement). Both
           Markdown-out surfaces — Download .md and Copy Markdown — build
           the same bytes, so the document's properties travel with the
           file however it leaves the app. The stored source itself is
           never rewritten. */
        markdownExport: function () {
            if (!App.current) return "";
            /* When the source already carried a front-matter block it
               is replaced by the effective block (its own values ride
               along through the metadata fallbacks, and unmanaged keys
               are carried over); without one, the metadata block is
               simply prepended to the untouched source. */
            var split = Parser.splitFrontmatter(App.current.source);
            var block = Exporter.frontmatter(split.raw, split.meta);
            return split.hasFrontmatter
                ? block + split.body
                : block + App.current.source;
        },

        download: function () {
            if (!App.current) return;
            try {
                Exporter.downloadBlob(
                    Exporter.markdownExport(),
                    Exporter.downloadName(),
                    "text/markdown;charset=utf-8",
                );
                UI.toast("Download started");
            } catch (e) {
                UI.toast("Download failed", true);
            }
        },

        /* Print path: the document itself prints — no table-of-contents
           page is rendered (the browser's print pipeline decides what a
           saved PDF contains; the app makes no outline/bookmark claim).
           The PDF's Title metadata comes from document.title, which
           applyDoc keeps in sync with the effective (metadata) title. */
        printDoc: function () {
            try {
                window.print();
            } catch (e) {
                UI.toast("Printing is not available here", true);
            }
        },
    };

