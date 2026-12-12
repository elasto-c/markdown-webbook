/* Application lifecycle, document orchestration and import handling
 * Dependencies: the persistence, document, reader and UI modules.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ================================ App ================================== */

    var App = {
        state: "booting", /* booting | empty | loading | reading | error */
        current: null,
        pendingFile: null,
        persistFailed: false,

        /* True while the focus sits in an editable control — the global
           key layer must never intercept typing (inputs, textareas and
           contenteditable hosts, e.g. the find field or the metadata
           description editor). */
        typingTarget: function (t) {
            return (
                !!t &&
                (t.tagName === "INPUT" ||
                    t.tagName === "TEXTAREA" ||
                    t.isContentEditable)
            );
        },

        cacheDom: function () {
            App.dom = {
                content: $("content"),
                empty: $("empty-state"),
                fatal: $("fatal"),
                fatalMsg: $("fatal-msg"),
                headerTitle: $("header-title"),
                footerTitle: $("footer-title"),
                footerSep: $("footer-sep"),
                btnToc: $("btn-toc"),
                btnDocs: $("btn-docs"),
                btnOpenEmpty: $("btn-open-empty"),
                fileInput: $("file-input"),
                btnSearch: $("btn-search"),
                btnAa: $("btn-aa"),
                btnMore: $("btn-more"),
                aaPopover: $("aa-popover"),
                docMenu: $("doc-menu"),
                moreMenu: $("more-menu"),
                scrim: $("scrim"),
                tocSidebar: $("toc-sidebar"),
            };
        },

        boot: function () {
            try {
                /* First thing, before any mutation: snapshot the pristine
                   page — the standalone-HTML export is rebuilt from it. */
                App.captureBootHTML();
                App.cacheDom();
                App.bindChrome();
                Nav.bind();
                Settings.load();
                Settings.applyAll();
                Settings.watchSystem();
                App.syncSettingsUi();
                App.syncStripUi();
                Find.init();
                Palette.init();
                Help.init();
                Meta.init();
                OpenUrl.init();
                Lightbox.init();
                App.purgeLegacyStrictPrefs();
                MediaTools.init();
                Source.loadLast();

                var embedded = App.readEmbedded();
                if (embedded) {
                    App.loadDocument(embedded, "embedded");
                } else if (Source.last && Source.last.source) {
                    /* Restored docs keep their import provenance so the
                       extension-aware Download label survives a refresh. */
                    App.pendingFile = Source.last.fileExt
                        ? {
                              name: Source.last.fileName || null,
                              ext: Source.last.fileExt,
                          }
                        : null;
                    App.loadDocument(Source.last.source, "restored");
                } else {
                    App.showEmpty();
                }
            } catch (err) {
                App.showFatal(err);
            }
        },

        captureBootHTML: function () {
            try {
                App.bootHTML =
                    "<!doctype html>\n" +
                    document.documentElement.outerHTML;
            } catch (e) {
                App.bootHTML = null;
            }
        },

        readEmbedded: function () {
            /* R14 JSON embed (export path) — checked first. */
            if (
                window.MDWB_EMBED &&
                typeof window.MDWB_EMBED.source === "string" &&
                window.MDWB_EMBED.source.trim()
            ) {
                return window.MDWB_EMBED.source;
            }
            var src = $("markdown-source");
            if (src) {
                var t = (src.textContent || "").trim();
                if (t) return t;
            }
            /* Legacy two-block embedding */
            var contentEl = $("markdown-content");
            if (contentEl) {
                var c = (contentEl.textContent || "").trim();
                if (c) {
                    var titleEl = $("markdown-title");
                    var title = titleEl
                        ? (titleEl.textContent || "").trim()
                        : "";
                    if (title) c = "---\ntitle: " + title + "\n---\n\n" + c;
                    return c;
                }
            }
            return null;
        },

        /* -------------------- document lifecycle (R3, R4) ------------------ */

        loadDocument: function (source, origin) {
            if (
                !App._skipConfirm &&
                App.current &&
                App.current.persisted === false &&
                App.current.origin !== "embedded"
            ) {
                var proceed = window.confirm(
                    "Replace the current document? It could not be saved on this device and will be lost.",
                );
                if (!proceed) return;
            }
            App._skipConfirm = false;

            App.persistFailed = false;
            App.state = "loading";
            App.closePopovers();
            Palette.close();
            Find.invalidate();

            if (source.length > HEAVY_DOC_CHARS) {
                UI.showLoading();
                setTimeout(function () {
                    App.doLoad(source, origin);
                }, 30);
            } else {
                App.doLoad(source, origin);
            }
        },

        doLoad: function (source, origin) {
            try {
                var split = Parser.splitFrontmatter(source);
                var docId = djb2(source);
                /* Raw HTML handling is a reading setting (Aa popover, R20).
                   The former per-document doc-menu override was removed —
                   global setting only. */
                var strictHtml = Settings.get("rawHtml");
                var html = Parser.render(split.body, strictHtml);

                App.dom.content.innerHTML = html;
                /* Pin too-wide tables to their scrollable width now that
                   the content is live (see Enhancer.settleTables). */
                Enhancer.settleTables(App.dom.content);
                var headings = Enhancer.collect(App.dom.content);
                var meta = App.resolveMeta(split.meta, headings);

                var doc = {
                    source: source,
                    meta: meta,
                    id: docId,
                    origin: origin,
                    headings: headings,
                    strictHtml: strictHtml,
                    persisted: origin === "embedded",
                    /* Import provenance (1.8.0): the original file name and
                       extension when the document arrived from a file or a
                       url — null for embedded/restored-without-provenance. */
                    fileName: App.pendingFile ? App.pendingFile.name : null,
                    fileExt: App.pendingFile ? App.pendingFile.ext : null,
                };
                App.pendingFile = null;
                App.current = doc;

                App.applyDoc(doc);
                /* Persisted task ticks re-apply after every render, so a
                   strict-HTML toggle or reload never loses them (M1 1.3). */
                App.applyTaskStates(doc);

                if (doc.origin !== "embedded") {
                    doc.persisted = Source.saveDoc(doc);
                    if (!doc.persisted) {
                        App.persistFailed = true;
                        UI.toast(
                            "Couldn't save locally — a refresh may lose this document",
                            true,
                        );
                    }
                }

                UI.hideLoading();
                App.state = "reading";
                App.syncToolbar();
                App.syncDownloadLabel();

                if (origin === "restored")
                    UI.toast('Restored "' + Meta.effectiveMeta().title + '"');
                else if (origin === "imported" || origin === "pasted")
                    UI.toast('Opened "' + Meta.effectiveMeta().title + '"');
                /* origin "url" stays silent by design: the dialog closing is
                   the success signal (1.8.0). The media pass (1.8.6) ran
                   BEFORE the render — with Strip remote media on, the
                   stored document is already the stripped source. */
            } catch (err) {
                UI.hideLoading();
                App.showFatal(err);
            }
        },

        resolveMeta: function (fmMeta, headings) {
            var meta = {
                title: "",
                author: "",
                date: "",
                lang: "",
            };
            ["title", "author", "date", "lang"].forEach(function (k) {
                if (fmMeta && fmMeta[k]) meta[k] = String(fmMeta[k]).slice(0, 200);
            });

            if (!meta.title) {
                for (var i = 0; i < headings.length; i++) {
                    if (headings[i].level === 1) {
                        meta.title = headings[i].text;
                        break;
                    }
                }
            }
            meta.title = meta.title
                ? meta.title.slice(0, 80)
                : "Untitled";
            return meta;
        },

        applyTitle: function (t) {
            /* Every chrome surface that names the document in one place:
               browser tab, toolbar and footer (1.8.2). */
            document.title = t;
            App.dom.headerTitle.textContent = t;
            App.dom.footerTitle.textContent = t;
        },

        applyDoc: function (doc) {
            /* A document with saved metadata shows its captured title from
               the moment it loads — restored docs included (1.8.2). */
            App.applyTitle(Meta.effectiveMeta().title);
            App.dom.footerTitle.hidden = false;
            App.dom.footerSep.hidden = false;
            if (doc.meta.lang)
                document.documentElement.lang = doc.meta.lang;

            App.dom.empty.hidden = true;
            App.dom.content.hidden = false;

            Nav.buildToC(doc.headings);
            Nav.activeId = null;
            Nav.restoreScroll();
            Nav.updateActive();
            Nav.updateChrome();
        },

        /* Re-apply persisted task ticks to the freshly rendered DOM. */
        applyTaskStates: function (doc) {
            var saved = DocPref.get(doc.id, "tasks", null);
            if (!saved) return;
            Array.prototype.forEach.call(
                App.dom.content.querySelectorAll(".task-checkbox"),
                function (box) {
                    var idx = box.getAttribute("data-task-index");
                    if (idx != null && idx in saved) box.checked = !!saved[idx];
                },
            );
        },

        showEmpty: function () {
            App.state = "empty";
            App.current = null;
            document.title = "Markdown Webbook";
            App.dom.headerTitle.textContent = "Markdown Webbook";
            App.dom.footerTitle.hidden = true;
            App.dom.footerSep.hidden = true;
            App.dom.content.hidden = true;
            App.dom.content.innerHTML = "";
            App.dom.empty.hidden = false;
            Nav.buildToC([]);
            Nav.updateChrome();
            App.syncToolbar();
            App.syncDownloadLabel();
        },

        /* ------------------------- chrome & states ------------------------- */

        syncToolbar: function () {
            var disabled = App.state !== "reading";
            App.dom.btnSearch.disabled = disabled;
            [
                "mi-copy-md",
                "mi-copy-text",
                "mi-download",
                "mi-export",
                "mi-publish",
                "mi-print",
                "mi-meta",
                "mi-pubmenu",
                "mi-find",
            ].forEach(function (id) {
                var el = $(id);
                if (el) el.disabled = disabled;
            });
        },

        /* Extension-aware doc-menu label (1.8.0): "Download .mdx" for an
           imported .mdx file, "Download .md" otherwise. Only the item's
           text node is rewritten — the icon must survive. */
        syncDownloadLabel: function () {
            var item = $("mi-download");
            if (!item) return;
            var label = Exporter.downloadLabel();
            for (var i = 0; i < item.childNodes.length; i++) {
                var n = item.childNodes[i];
                if (
                    n.nodeType === 3 &&
                    n.nodeValue &&
                    n.nodeValue.indexOf("Download") !== -1
                ) {
                    n.nodeValue = n.nodeValue.replace(
                        /Download\s+\.[a-z0-9]+/i,
                        label,
                    );
                    break;
                }
            }
        },

        /* ------------------- popovers (Aa settings, menu) ------------------ */

        /* Publication preference: does the exported publishable HTML keep
           its reader menu? Per-document (DocPref), default on. */
        syncPubMenuUi: function () {
            var item = $("mi-pubmenu");
            if (!item) return;
            var on = App.current
                ? Publication.includeMenu(App.current.id)
                : true;
            item.setAttribute("aria-checked", on ? "true" : "false");
        },

        togglePubMenu: function () {
            if (!App.current) return;
            var next = !Publication.includeMenu(App.current.id);
            DocPref.set(App.current.id, "pubMenu", next);
            App.syncPubMenuUi();
            UI.toast(
                next
                    ? "Publication will include the document menu"
                    : "Publication will be the document only",
            );
        },

        /* "Strip remote media" (1.8.1, reshaped 1.8.6): a global import
           behaviour, persisted app-wide (not per document) and applied the
           next time content arrives from a file, a url, the clipboard or
           dragged text. Off (default) keeps remote media untouched; on,
           the stripping pass runs before render and store. */
        syncStripUi: function () {
            var item = $("mi-strip");
            if (item)
                item.setAttribute(
                    "aria-checked",
                    MediaTools.stripEnabled ? "true" : "false",
                );
        },

        toggleStripMedia: function () {
            MediaTools.setStrip(!MediaTools.stripEnabled);
            App.syncStripUi();
            UI.toast(
                MediaTools.stripEnabled
                    ? "Remote media will be stripped when importing"
                    : "Remote media will be kept when importing",
            );
        },

        /* ------------------ paste from clipboard (1.8.6) -------------------*/

        /* One API, one gesture: navigator.clipboard.readText() is invoked
           SYNCHRONOUSLY inside this handler — the direct user-gesture call
           stack the Async Clipboard API requires — so the browser's
           transient activation is intact and the native permission prompt
           appears whenever the origin's clipboard-read state is 'prompt'.
           Everything after the call only handles its outcome: a resolved
           payload flows through the media pipeline per the Strip remote
           media state; a rejected one is classified (denied, non-text,
            empty) and announced with a non-intrusive error toast. Never
           throws. */
        pasteFromClipboard: function () {
            var fail = function (msg) {
                UI.toast(msg, true);
            };
            var board = navigator.clipboard || null;
            if (!board || typeof board.readText !== "function") {
                fail("Pasting isn't available in this browser");
                return;
            }
            var reading;
            try {
                /* Still inside the gesture's call stack — the read request
                   reaches the browser before any await can break it. */
                reading = Promise.resolve(board.readText());
            } catch (e) {
                fail("Couldn't read the clipboard — copy the text and try again");
                return;
            }
            reading.then(
                function (text) {
                    text = text == null ? "" : String(text);
                    if (!text.trim()) {
                        fail("The clipboard is empty");
                        return;
                    }
                    App.importPasted(text);
                },
                function (err) {
                    var name = err && err.name ? String(err.name) : "";
                    if (name === "NotFoundError" || name === "DataError") {
                        /* Chromium answers a clipboard that holds no text
                           representation with NotFoundError. */
                        fail(
                            "The clipboard doesn't hold any text — copy the Markdown source and try again",
                        );
                    } else if (
                        name === "NotAllowedError" ||
                        name === "SecurityError"
                    ) {
                        /* Permission denied, or the prompt was dismissed. */
                        fail(
                            "Clipboard access was denied — allow it and try again",
                        );
                    } else {
                        fail(
                            "Couldn't read the clipboard — copy the text and try again",
                        );
                    }
                },
            );
        },

        /* Clipboard text confirmed as text: run the media pre-render pass,
           then render. loadDocument's own toast is the success message. */
        importPasted: function (text) {
            App.pendingFile = null; /* clipboard content has no file provenance */
            MediaTools.prepare(text).then(function (prepared) {
                App.loadDocument(prepared, "pasted");
            });
        },

        /* One-time cleanup: the per-document raw-HTML override was removed
           with its doc-menu control — leftover state is deleted, not kept
           hidden (remove, don't hide). */
        purgeLegacyStrictPrefs: function () {
            if (!Storage.available) return;
            var stale = [];
            try {
                for (var i = 0; i < localStorage.length; i++) {
                    var k = localStorage.key(i);
                    if (k && k.indexOf(LS_PREFIX + "docpref:") === 0)
                        stale.push(k);
                }
            } catch (e) {
                return;
            }
            stale.forEach(function (k) {
                try {
                    var prefs = JSON.parse(localStorage.getItem(k));
                    if (prefs && "rawHtml" in prefs) {
                        delete prefs.rawHtml;
                        var empty = true;
                        for (var any in prefs) {
                            empty = false;
                            break;
                        }
                        if (empty) localStorage.removeItem(k);
                        else localStorage.setItem(k, JSON.stringify(prefs));
                    }
                } catch (e) {}
            });
        },

        openPopover: function (pop, trigger) {
            Lightbox.close();
            App.closePopovers();
            pop.hidden = false;
            /* Popovers marked data-anchor="trigger-left" hang directly
               beneath their trigger — the document menu opens under the
               document icon on every viewport size. */
            if (pop.getAttribute("data-anchor") === "trigger-left") {
                var left = trigger.getBoundingClientRect().left;
                var maxLeft = (window.innerWidth || 0) - pop.offsetWidth - 8;
                pop.style.right = "auto";
                pop.style.left = Math.max(8, Math.min(left, maxLeft)) + "px";
            }
            trigger.classList.add("active");
            trigger.setAttribute("aria-expanded", "true");
            App.activePopover = { pop: pop, trigger: trigger };
            var first = pop.querySelector(
                "button:not([disabled]), [aria-pressed]",
            );
            if (first) first.focus();
        },

        closePopovers: function (refocus) {
            var active = App.activePopover;
            if (!active) return;
            App.activePopover = null;
            active.pop.hidden = true;
            active.trigger.classList.remove("active");
            active.trigger.setAttribute("aria-expanded", "false");
            if (refocus && !active.trigger.disabled) active.trigger.focus();
        },

        toggleAa: function () {
            if (
                App.activePopover &&
                App.activePopover.pop === App.dom.aaPopover
            )
                App.closePopovers(true);
            else App.openPopover(App.dom.aaPopover, App.dom.btnAa);
        },

        toggleDocs: function () {
            if (
                App.activePopover &&
                App.activePopover.pop === App.dom.docMenu
            )
                App.closePopovers(true);
            else {
                App.syncToolbar();
                App.syncPubMenuUi();
                App.syncStripUi();
                App.openPopover(App.dom.docMenu, App.dom.btnDocs);
            }
        },

        toggleMore: function () {
            if (
                App.activePopover &&
                App.activePopover.pop === App.dom.moreMenu
            )
                App.closePopovers(true);
            else {
                App.syncToolbar();
                App.openPopover(App.dom.moreMenu, App.dom.btnMore);
            }
        },

        syncSettingsUi: function () {
            if (!App.dom || !App.dom.aaPopover) return;
            Array.prototype.forEach.call(
                App.dom.aaPopover.querySelectorAll(".seg"),
                function (seg) {
                    var key = seg.getAttribute("data-setting");
                    var value = Settings.get(key);
                    Array.prototype.forEach.call(
                        seg.querySelectorAll("button"),
                        function (btn) {
                            btn.setAttribute(
                                "aria-pressed",
                                btn.getAttribute("data-value") === value
                                    ? "true"
                                    : "false",
                            );
                        },
                    );
                },
            );
        },

        openToc: function () {
            Lightbox.close();
            /* Contents drawer and search layer are mutually exclusive
               (1.8.0): opening the drawer dismisses an open findbar. */
            if (Find.isOpen) Find.close();
            App.dom.tocSidebar.classList.add("open");
            App.dom.btnToc.classList.add("active");
            App.dom.btnToc.setAttribute("aria-expanded", "true");
            if (isMobileWidth()) App.dom.scrim.hidden = false;
            var first = App.dom.tocSidebar.querySelector("a.toc-link");
            if (first) first.focus();
        },

        closeToc: function () {
            var wasOpen = App.dom.tocSidebar.classList.contains("open");
            App.dom.tocSidebar.classList.remove("open");
            App.dom.btnToc.classList.remove("active");
            App.dom.btnToc.setAttribute("aria-expanded", "false");
            App.dom.scrim.hidden = true;
            if (wasOpen) App.dom.btnToc.focus();
        },

        toggleToc: function () {
            if (App.dom.tocSidebar.classList.contains("open")) App.closeToc();
            else App.openToc();
        },


        /* ---------------------------- import (R3) -------------------------- */

        handleFile: function (file) {
            var okName = /\.(md|markdown|mdown|mdx|txt)$/i.test(file.name || "");
            var okType = /^text\/|markdown/i.test(file.type || "");
            if (!okName && !okType) {
                UI.toast(
                    "Unsupported file — please open .md, .markdown or .mdx",
                    true,
                );
                return;
            }
            /* Provenance for the extension-aware Download label + naming:
               .mdx imports download exactly as they were imported (1.8.0). */
            var m = /\.([a-z0-9]+)$/i.exec(file.name || "");
            App.pendingFile = {
                name: file.name || null,
                ext: m ? m[1].toLowerCase() : null,
            };
            var read;
            if (file.text) read = file.text();
            else {
                read = new Promise(function (resolve, reject) {
                    var r = new FileReader();
                    r.onload = function () {
                        resolve(String(r.result));
                    };
                    r.onerror = function () {
                        reject(r.error);
                    };
                    r.readAsText(file);
                });
            }
            read.then(
                function (text) {
                    if (text.indexOf("\u0000") !== -1) {
                        UI.toast(
                            "That looks like a binary file, not Markdown",
                            true,
                        );
                        return;
                    }
                    /* Media pre-render pass (1.8.1): local files go through
                       the same strip/embed decision as url and clipboard
                       imports. prepare() never rejects. */
                    MediaTools.prepare(text).then(function (prepared) {
                        App.loadDocument(prepared, "imported");
                    });
                },
                function () {
                    UI.toast("Could not read that file", true);
                },
            );
        },

        /* ------------------------- error boundary (R5) --------------------- */

        showFatal: function (err) {
            App.state = "error";
            UI.hideLoading();
            var msg = err && err.message ? String(err.message) : String(err);
            /* A trimmed stack helps report failures precisely; most readers
               will never see this panel, and those who do deserve detail. */
            if (err && err.stack) {
                var lines = String(err.stack)
                    .split("\n")
                    .slice(1, 4)
                    .map(function (l) {
                        return l.trim().replace(/\(.*$/, "");
                    })
                    .filter(Boolean);
                if (lines.length) msg += "  [" + lines.join(" | ") + "]";
            }
            try {
                $("fatal-msg").textContent =
                    "The reader hit an unexpected error and could not continue. " +
                    msg;
                App.dom.fatal.hidden = false;
                App.dom.content.hidden = true;
                App.dom.empty.hidden = true;
            } catch (e) {
                /* Even the error UI failed; leave the message in the console. */
                if (window.console && console.error) console.error(err);
            }
        },
    };
