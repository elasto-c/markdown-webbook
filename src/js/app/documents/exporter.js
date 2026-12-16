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

        download: function () {
            if (!App.current) return;
            try {
                Exporter.downloadBlob(
                    App.current.source,
                    Exporter.downloadName(),
                    "text/markdown;charset=utf-8",
                );
                UI.toast("Download started");
            } catch (e) {
                UI.toast("Download failed", true);
            }
        },

        /* Print path (1.9.3 refinement): the printed document carries its
           own semantic h1–h6 headings, which the browser's print pipeline
           turns into a PDF outline/bookmarks in readers that support them
           (Chromium's print-to-PDF derives the outline from heading
           elements). No table-of-contents page is rendered — a document
           without headings simply prints without any outline. The PDF's
           Title metadata comes from document.title, which applyDoc keeps
           in sync with the effective (metadata) title. */
        printDoc: function () {
            try {
                window.print();
            } catch (e) {
                UI.toast("Printing is not available here", true);
            }
        },
    };

