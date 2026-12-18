/* Application lifecycle, document orchestration and import handling
 * Dependencies: the persistence, document, reader and UI modules.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ================================ App ================================== */

    var App = {
        state: "booting", /* booting | empty | loading | reading | error */
        current: null,
        persistFailed: false,
        _operationSequence: 0,
        _lastCommittedOperationId: 0,
        _activeOperations: Object.create(null),
        _loadingOperationId: null,
        _lastPersistenceWarningAt: 0,
        /* Tracks only the persistent warning that describes the current
           document source failing to save. A later successful document save
           makes that warning obsolete; preference-write warnings remain
           independent and must not be dismissed by this path. */
        _documentPersistenceWarningMessage: null,
        activePopover: null,
        menuView: "home",
        menuReturnFocus: null,
        toolbarHidden: false,
        _toolbarScroll: { lastY: null, direction: 0, distance: 0 },

        createImportContext: function (origin, fileMeta) {
            var meta = fileMeta || {};
            var controller = typeof AbortController === "function"
                ? new AbortController()
                : null;
            var context = {
                id: ++App._operationSequence,
                origin: String(origin || "imported"),
                sourceName: meta.name || null,
                sourceExtension: meta.ext || null,
                startedAt: Date.now(),
                controller: controller,
                signal: controller ? controller.signal : null,
                retired: false,
            };
            App._activeOperations[context.id] = context;
            return context;
        },

        operationCanCommit: function (context) {
            return !!context && !context.retired &&
                !(context.signal && context.signal.aborted) &&
                context.id > App._lastCommittedOperationId;
        },

        finishImport: function (context) {
            if (!context || context.retired) return;
            context.retired = true;
            delete App._activeOperations[context.id];
        },

        cancelImport: function (context) {
            if (!context || context.retired) return;
            context.cancelled = true;
            try { if (context.controller) context.controller.abort(); } catch (e) {}
            try { if (typeof context.cancelRead === "function") context.cancelRead(); } catch (e) {}
            if (App._loadingOperationId === context.id) {
                App._loadingOperationId = null;
                UI.hideLoading();
            }
            App.finishImport(context);
        },

        utf8ByteLength: function (text, stopAt) {
            var value = String(text == null ? "" : text);
            var bytes = 0;
            for (var i = 0; i < value.length; i++) {
                var code = value.charCodeAt(i);
                if (code < 0x80) bytes += 1;
                else if (code < 0x800) bytes += 2;
                else if (code >= 0xD800 && code <= 0xDBFF && i + 1 < value.length &&
                    value.charCodeAt(i + 1) >= 0xDC00 && value.charCodeAt(i + 1) <= 0xDFFF) {
                    bytes += 4; i++;
                } else bytes += 3;
                if (stopAt && bytes > stopAt) return bytes;
            }
            return bytes;
        },

        notifyPersistenceFailure: function (message) {
            var now = Date.now();
            var toast = $("toast");
            var nextMessage = message || "Applied for this session, but couldn't save on this device";
            var visibleMessage = $("toast-message");
            /* Deduplicate the same warning while it is still visible, not
               every persistence warning indiscriminately. A failed document
               save and a failed preference write are distinct outcomes; the
               latter must not be swallowed by the former. */
            if (now - App._lastPersistenceWarningAt < 3500 && toast &&
                toast.classList.contains("show") &&
                toast.classList.contains("is-persistent") && visibleMessage &&
                visibleMessage.textContent === nextMessage) return;
            App._lastPersistenceWarningAt = now;
            UI.toast(nextMessage, true, {
                persistent: true,
                assertive: true,
            });
        },

        clearDocumentPersistenceWarning: function () {
            var previous = App._documentPersistenceWarningMessage;
            App._documentPersistenceWarningMessage = null;
            if (!previous) return false;

            var toast = $("toast");
            var message = $("toast-message");
            /* Do not clear an unrelated preference warning that may have
               superseded the document warning in the single-toast surface. */
            if (!toast || !toast.classList.contains("show") ||
                !toast.classList.contains("is-persistent") || !message ||
                message.textContent !== previous) return false;

            UI.dismissToast();
            return true;
        },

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
                toolbar: $("app-toolbar"),
                btnToc: $("btn-toc"),
                shareItem: $("mi-share"),
                btnOpenEmpty: $("btn-open-empty"),
                btnPasteEmpty: $("btn-paste-empty"),
                btnUrlEmpty: $("btn-url-empty"),
                fileInput: $("file-input"),
                btnSearch: $("btn-search"),
                btnMore: $("btn-more"),
                moreMenu: $("more-menu"),
                moreHome: $("more-home"),
                aaPopover: $("aa-popover"),
                docMenu: $("doc-menu"),
                editMenu: $("edit-menu"),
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
                App.setToolbarHidden(false);
                App.resetToolbarScroll(window.scrollY || 0);
                Settings.watchSystem();
                watchCapabilityQueries();
                App.syncSettingsUi();
                App.syncStripUi();
                Find.init();
                Tables.init();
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
                    App.loadDocument(embedded, "embedded", App.createImportContext("embedded"));
                } else if (Source.last && Source.last.source) {
                    /* Restored documents retain their own original filename. */
                    App.loadDocument(
                        Source.last.source,
                        "restored",
                        App.createImportContext("restored", {
                            name: Source.last.fileName || null,
                            ext: Source.last.fileExt || null,
                        }),
                    );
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

        loadDocument: function (source, origin, context) {
            var ctx = context || App.createImportContext(
                origin,
                origin === "reloaded" && App.current
                    ? { name: App.current.fileName, ext: App.current.fileExt }
                    : null,
            );
            var docOrigin = ctx.origin || origin || "imported";
            source = String(source == null ? "" : source);

            if (!App.operationCanCommit(ctx)) {
                App.finishImport(ctx);
                return false;
            }
            if (
                !App._skipConfirm &&
                App.current &&
                App.current.persisted === false &&
                App.current.origin !== "embedded"
            ) {
                var proceed = window.confirm(
                    "Replace the current document? It could not be saved on this device and will be lost.",
                );
                if (!proceed) {
                    App.finishImport(ctx);
                    return false;
                }
            }
            App._skipConfirm = false;

            App.closePopovers();
            Palette.close();
            Find.invalidate();
            /* A pinned sticky-header mirror must never outlive its
               source: drop it before the reader's content changes. */
            Tables.reset();

            var run = function () {
                if (!App.operationCanCommit(ctx)) {
                    if (App._loadingOperationId === ctx.id) {
                        App._loadingOperationId = null;
                        UI.hideLoading();
                    }
                    App.finishImport(ctx);
                    return;
                }
                App.doLoad(source, docOrigin, ctx);
            };

            if (source.length > HEAVY_DOC_CHARS) {
                App._loadingOperationId = ctx.id;
                UI.showLoading();
                setTimeout(run, 30);
            } else {
                run();
            }
            return true;
        },

        doLoad: function (source, origin, context) {
            var ctx = context;
            if (!App.operationCanCommit(ctx)) {
                App.finishImport(ctx);
                return false;
            }
            try {
                /* Prepare everything off-DOM first. A parser/enhancer failure
                   must not partially replace the currently committed reader. */
                var split = Parser.splitFrontmatter(source);
                var docId = djb2(source);
                var strictHtml = Settings.get("rawHtml");
                var html = Parser.render(split.body, strictHtml);
                if (!App.operationCanCommit(ctx)) {
                    App.finishImport(ctx);
                    return false;
                }
                var fragment = document.createElement("div");
                fragment.innerHTML = html;
                var headings = Enhancer.collect(fragment);
                var meta = App.resolveMeta(split.meta, headings);
                var doc = {
                    source: source,
                    meta: meta,
                    id: docId,
                    origin: origin,
                    headings: headings,
                    strictHtml: strictHtml,
                    persisted: origin === "embedded",
                    fileName: ctx.sourceName || null,
                    fileExt: ctx.sourceExtension || null,
                };

                if (!App.operationCanCommit(ctx)) {
                    App.finishImport(ctx);
                    return false;
                }
                App.persistFailed = false;
                App.dom.content.innerHTML = html;
                App.current = doc;
                App._lastCommittedOperationId = ctx.id;
                if (App._loadingOperationId && App._loadingOperationId < ctx.id) {
                    App._loadingOperationId = null;
                    UI.hideLoading();
                }
                App.applyDoc(doc);
                Enhancer.settleTables(App.dom.content);
                Tables.settle(App.dom.content);
                App.applyTaskStates(doc);

                if (doc.origin !== "embedded") {
                    doc.persisted = Source.saveDoc(doc);
                    if (!doc.persisted) {
                        App.persistFailed = true;
                        /* Do not let the ordinary "Opened…" confirmation below
                           overwrite this warning. A document that is only present
                           in memory is not durably saved. */
                        App._documentPersistenceWarningMessage =
                            "Couldn't save on this device — a refresh may lose this document";
                        App.notifyPersistenceFailure(App._documentPersistenceWarningMessage);
                    } else {
                        /* A successfully committed and persisted replacement
                           resolves any earlier warning about losing the prior
                           in-memory-only source. Leave unrelated preference
                           persistence warnings untouched. */
                        App.clearDocumentPersistenceWarning();
                    }
                }

                if (App._loadingOperationId === ctx.id) {
                    App._loadingOperationId = null;
                    UI.hideLoading();
                }
                App.state = "reading";
                App.syncToolbar();
                App.syncDownloadLabel();

                /* A successful render is not the same as a durable save.
                   Suppress success copy when local persistence failed; the
                   warning above is the truthful outcome for this document. */
                if (doc.persisted) {
                    if (origin === "restored")
                        UI.toast('Restored "' + Meta.effectiveMeta().title + '"');
                    else if (origin === "imported" || origin === "pasted" || origin === "url")
                        UI.toast('Opened "' + Meta.effectiveMeta().title + '"');
                }
                App.finishImport(ctx);
                return true;
            } catch (err) {
                if (App._loadingOperationId === ctx.id) {
                    App._loadingOperationId = null;
                    UI.hideLoading();
                }
                App.finishImport(ctx);
                if (App.current) {
                    App.state = "reading";
                    UI.toast("Couldn't open that document", true);
                } else {
                    App.showFatal(err);
                }
                return false;
            }
        },

        resolveMeta: function (fmMeta, headings) {
            var meta = {
                title: "",
                author: "",
                date: "",
                lang: "",
                description: "",
                modified: "",
                canonical: "",
            };
            ["title", "author", "date", "lang"].forEach(function (k) {
                if (fmMeta && fmMeta[k]) meta[k] = String(fmMeta[k]).slice(0, 200);
            });
            /* The export path (1.9.3) writes these document properties back
               as front matter; recognising them keeps the download → open
               round-trip lossless. */
            ["description", "modified", "canonical"].forEach(function (k) {
                if (fmMeta && fmMeta[k])
                    meta[k] = String(fmMeta[k]).slice(0, 500);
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

        /* --- Share (1.9.4) ------------------------------------------------
           The More menu grows a Share action — placed before Command —
           exactly while the document carries a reasonably valid canonical
           URL (Edit HTML metadata). It opens the OS share sheet via
           navigator.share; where no sheet exists (or it fails) the link
           still travels through the clipboard. The item is reader-facing
           and therefore travels with both HTML exports. */

        /* "Reasonably valid": an absolute http(s) URL the URL parser
           accepts. Anything else (relative paths, other schemes, blank)
           keeps the item out of the menu. */
        shareUrl: function () {
            var canonical = "";
            try {
                canonical = String(Meta.effectiveMeta().canonical || "").trim();
            } catch (e) {
                return "";
            }
            if (!canonical) return "";
            try {
                var parsed = new URL(canonical);
                if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
                    return "";
                return parsed.href;
            } catch (e) {
                return "";
            }
        },

        syncShareItem: function () {
            var item = App.dom.shareItem;
            if (item) item.hidden = !App.shareUrl();
        },

        /* Document favicon (1.9.5): one managed <link rel="icon"> in the
           live head swaps to the document's data URL and back to the app's
           own book icon when the document has none. The swap survives
           nothing — the boot snapshot keeps the default, and each export
           path re-applies the document's favicon explicitly. */
        applyFavicon: function () {
            var link = document.querySelector('link[rel="icon"]');
            if (!link) return;
            if (!App.defaultFavicon)
                App.defaultFavicon = link.getAttribute("href") || "";
            var favicon = "";
            try {
                favicon = String(Meta.effectiveMeta().favicon || "");
            } catch (e) {
                favicon = "";
            }
            var safe = favicon && Meta.isSafeFaviconDataUrl(favicon)
                ? favicon
                : "";
            var next = safe || App.defaultFavicon;
            if (link.getAttribute("href") !== next)
                link.setAttribute("href", next);
        },

        shareDocument: function () {
            var url = App.shareUrl();
            if (!url) {
                /* The item is hidden without a canonical URL; this is the
                   guard for a race (metadata changed while the menu was
                   open). */
                App.syncShareItem();
                UI.toast("Sharing needs a canonical URL in document metadata", true);
                return;
            }
            if (navigator.share) {
                navigator
                    .share({ title: Meta.effectiveMeta().title, url: url })
                    .catch(function (err) {
                        /* Dismissing the sheet is a user choice, not a
                       failure to share. */
                        if (err && err.name === "AbortError") return;
                        App.fallbackShare(url);
                    });
                return;
            }
            App.fallbackShare(url);
        },

        fallbackShare: function (url) {
            Exporter.copyText(
                url,
                "Sharing is unavailable here — link copied instead",
            );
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
            App.syncShareItem();
            App.applyFavicon();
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
                "mi-edit",
            ].forEach(function (id) {
                var el = $(id);
                if (el) el.disabled = disabled;
            });
            var meta = $("mi-meta");
            if (meta) meta.disabled = disabled;
        },

        /* Extension-aware doc-menu label (1.8.0): "Download .mdx" for an
           imported .mdx file, "Download .md" otherwise. The label lives in
           the row's .menu-item-text span — only that text is rewritten, so
           the icon and layout survive untouched. */
        syncDownloadLabel: function () {
            var item = $("mi-download");
            if (!item) return;
            var label = item.querySelector(".menu-item-text");
            if (!label) return;
            var next = Exporter.downloadLabel();
            label.textContent = String(label.textContent).replace(
                /Download\s+\.[a-z0-9]+/i,
                next,
            );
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
            var saved = DocPref.set(App.current.id, "pubMenu", next);
            App.syncPubMenuUi();
            if (!saved) App.notifyPersistenceFailure();
            else UI.toast(
                next
                    ? "Publication will include the document menu"
                    : "Publication will be the document only",
            );
        },

        /* "Strip media on import": a global import behaviour, persisted app-wide
           (not per document) and applied the next time content arrives from
           a file, a URL, the clipboard or dragged text. Off (default) keeps
           supported media syntax untouched; on, the structural stripping
           pass runs before render and store, including relative/local paths. */
        syncStripUi: function () {
            var item = $("mi-strip");
            if (item)
                item.setAttribute(
                    "aria-checked",
                    MediaTools.stripEnabled ? "true" : "false",
                );
        },

        toggleStripMedia: function () {
            var saved = MediaTools.setStrip(!MediaTools.stripEnabled);
            App.syncStripUi();
            if (!saved) App.notifyPersistenceFailure();
            else UI.toast(
                MediaTools.stripEnabled
                    ? "Supported media will be stripped on import"
                    : "Supported media will be kept on import",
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
            var context = App.createImportContext("pasted");
            var reading;
            try {
                /* Still inside the gesture's call stack — the read request
                   reaches the browser before any await can break it. */
                reading = Promise.resolve(board.readText());
            } catch (e) {
                App.finishImport(context);
                fail("Couldn't read the clipboard — copy the text and try again");
                return;
            }
            reading.then(
                function (text) {
                    text = text == null ? "" : String(text);
                    if (!text.trim()) {
                        App.finishImport(context);
                        fail("The clipboard is empty");
                        return;
                    }
                    App.importPasted(text, context);
                },
                function (err) {
                    App.finishImport(context);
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
        importPasted: function (text, context) {
            var ctx = context || App.createImportContext("pasted");
            text = String(text == null ? "" : text);
            if (!App.operationCanCommit(ctx)) return App.finishImport(ctx);
            if (App.utf8ByteLength(text, MAX_IMPORT_BYTES) > MAX_IMPORT_BYTES) {
                App.finishImport(ctx);
                UI.toast("That text is too large to open (maximum " + App.formatImportLimit() + ")", true);
                return;
            }
            MediaTools.prepare(text).then(function (prepared) {
                if (!App.operationCanCommit(ctx)) return App.finishImport(ctx);
                App.loadDocument(prepared, "pasted", ctx);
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

        /* One popover owner manages the unified More surface. File, View and
           Edit are internal views; they never become competing popovers.
           A menu and the findbar are mutually exclusive (1.9.3): opening
           one dismisses the other, mirroring the contents-drawer rule. */
        openPopover: function (pop, trigger) {
            Lightbox.close();
            if (Find.isOpen) Find.close();
            App.closePopovers();
            /* Any exit still animating from a previous close is
               superseded: its tail must never hide a fresh open. */
            App.popExitToken = (App.popExitToken || 0) + 1;
            pop.hidden = false;
            trigger.classList.add("active");
            trigger.setAttribute("aria-expanded", "true");
            App.activePopover = { pop: pop, trigger: trigger };
            var candidates = pop.querySelectorAll("button:not([disabled])");
            var first = null;
            for (var i = 0; i < candidates.length; i++) {
                var node = candidates[i];
                var hiddenParent = false;
                while (node && node !== pop) {
                    if (node.hidden) { hiddenParent = true; break; }
                    node = node.parentElement;
                }
                if (!hiddenParent) { first = candidates[i]; break; }
            }
            if (first) first.focus();
        },

        resetMoreMenuView: function () {
            if (!App.dom || !App.dom.moreMenu) return;
            App.menuView = "home";
            App.menuReturnFocus = null;
            Array.prototype.forEach.call(
                App.dom.moreMenu.querySelectorAll("[data-menu-panel]"),
                function (panel) { panel.hidden = true; },
            );
            if (App.dom.moreHome) App.dom.moreHome.hidden = false;
            Array.prototype.forEach.call(
                App.dom.moreMenu.querySelectorAll("[data-menu-view]"),
                function (button) { button.setAttribute("aria-expanded", "false"); },
            );
        },

        showMoreView: function (view, focusTarget) {
            var valid = ["home", "file", "view", "edit"];
            if (valid.indexOf(view) === -1) return false;
            if (!App.dom || !App.dom.moreMenu) return false;
            var previousView = App.menuView;
            if (view === "home" && previousView !== "home") {
                focusTarget = focusTarget || App.menuReturnFocus;
                App.menuReturnFocus = null;
            } else if (view !== "home" && previousView === "home") {
                App.menuReturnFocus = focusTarget || App.dom.moreHome.querySelector('[data-menu-view="' + view + '"]');
            }
            App.menuView = view;
            if (App.dom.moreMenu) {
                /* Submenu navigation (1.9.5): the journey into File,
                   View or Edit travels forward; the back control returns.
                   The router records the direction so the entering panel
                   slides in from the side it came from. */
                App.dom.moreMenu.setAttribute(
                    "data-nav",
                    view === "home" ? "back" : "forward",
                );
                var titleIds = {
                    home: "more-home-title",
                    file: "file-menu-title",
                    view: "view-menu-title",
                    edit: "edit-menu-title",
                };
                App.dom.moreMenu.setAttribute("aria-labelledby", titleIds[view]);
            }
            if (App.dom.moreHome) App.dom.moreHome.hidden = view !== "home";
            Array.prototype.forEach.call(
                App.dom.moreMenu.querySelectorAll("[data-menu-panel]"),
                function (panel) {
                    panel.hidden = panel.getAttribute("data-menu-panel") !== view;
                },
            );
            Array.prototype.forEach.call(
                App.dom.moreMenu.querySelectorAll("[data-menu-view]"),
                function (button) {
                    button.setAttribute(
                        "aria-expanded",
                        button.getAttribute("data-menu-view") === view ? "true" : "false",
                    );
                },
            );
            if (view === "file") {
                App.syncToolbar();
                App.syncPubMenuUi();
                App.syncStripUi();
            } else if (view === "view") {
                App.syncSettingsUi();
            }
            var target = focusTarget || (view === "home"
                ? App.dom.moreHome.querySelector("button:not([hidden]):not([disabled])")
                : App.dom.moreMenu.querySelector('[data-menu-panel="' + view + '"] button:not([disabled])'));
            if (target && target.focus) target.focus();
            return true;
        },

        openMoreView: function (view) {
            if (!App.activePopover || App.activePopover.pop !== App.dom.moreMenu) {
                App.resetMoreMenuView();
                App.syncToolbar();
                App.openPopover(App.dom.moreMenu, App.dom.btnMore);
            }
            return App.showMoreView(view || "home");
        },

        closePopovers: function (refocus) {
            var active = App.activePopover;
            if (!active) return;
            App.activePopover = null;
            /* The dismissal's state settles immediately (trigger,
               focus, view reset); the popover itself plays a short
               exit and hides on completion — synchronously wherever
               animations cannot run (UI.hideAnimated, 1.9.5). A newer
               open supersedes the tail and keeps the popover visible. */
            var token = (App.popExitToken = (App.popExitToken || 0) + 1);
            App.resetMoreMenuView();
            active.trigger.classList.remove("active");
            active.trigger.setAttribute("aria-expanded", "false");
            if (refocus && !active.trigger.disabled) active.trigger.focus();
            UI.hideAnimated(
                active.pop,
                function () {
                    if (token !== App.popExitToken) return;
                    active.pop.hidden = true;
                },
                [
                    { opacity: 1, transform: "translateY(-1px) scale(1)" },
                    { opacity: 0, transform: "translateY(-5px) scale(0.98)" },
                ],
                120,
            );
        },

        toggleMore: function () {
            if (App.activePopover && App.activePopover.pop === App.dom.moreMenu)
                App.closePopovers(true);
            else {
                App.resetMoreMenuView();
                App.syncToolbar();
                App.openPopover(App.dom.moreMenu, App.dom.btnMore);
            }
        },

        setToolbarHidden: function (hidden) {
            var next = !!hidden;
            if (!App.dom || !App.dom.toolbar) return;
            if (next && App.dom.toolbar.contains(document.activeElement)) return;
            App.toolbarHidden = next;
            document.documentElement.setAttribute(
                "data-toolbar-hidden",
                next ? "true" : "false",
            );
            /* Chrome geometry changed: a pinned table header follows it
               immediately rather than waiting for the next scroll tick.
               The live measurement also rides the 0.18s slide itself,
               because update() reads the toolbar's current rect. */
            Tables.update();
        },

        toolbarMustStayVisible: function () {
            if (Settings.get("autoHide") !== "on") return true;
            /* An open Find bar no longer pins the toolbar (1.9.3
               refinement): with auto-hide on, the toolbar hides even while
               Find is active and the find bar docks to the reading-progress
               line (see the search-layer rules). Menus, dialogs, overlays,
               the drawer and focused toolbar controls still pin it. */
            if (App.activePopover || Palette.open || Meta.open ||
                OpenUrl.open || Help.open || Lightbox.open) return true;
            if (App.dom && App.dom.tocSidebar && App.dom.tocSidebar.classList.contains("open")) return true;
            if (App.dom && App.dom.toolbar && App.dom.toolbar.contains(document.activeElement)) return true;
            return false;
        },

        resetToolbarScroll: function (y) {
            App._toolbarScroll = {
                lastY: typeof y === "number" ? y : (window.scrollY || 0),
                direction: 0,
                distance: 0,
            };
        },

        updateToolbarAutoHide: function (scrollY) {
            if (Settings.get("autoHide") !== "on") {
                App.setToolbarHidden(false);
                App.resetToolbarScroll(scrollY);
                return;
            }
            var state = App._toolbarScroll;
            var y = Math.max(0, Number(scrollY) || 0);
            if (state.lastY == null || y < 24) {
                App.resetToolbarScroll(y);
                App.setToolbarHidden(false);
                return;
            }
            if (App.toolbarMustStayVisible()) {
                App.resetToolbarScroll(y);
                App.setToolbarHidden(false);
                return;
            }
            var delta = y - state.lastY;
            state.lastY = y;
            if (Math.abs(delta) < 2) return;
            var direction = delta > 0 ? 1 : -1;
            if (direction !== state.direction) {
                state.direction = direction;
                state.distance = 0;
            }
            state.distance += Math.abs(delta);
            if (direction > 0 && y > 96 && state.distance >= 42)
                App.setToolbarHidden(true);
            else if (direction < 0 && state.distance >= 20)
                App.setToolbarHidden(false);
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
            App.setToolbarHidden(false);
            /* Contents drawer and search layer are mutually exclusive
               (1.8.0): opening the drawer dismisses an open findbar. */
            if (Find.isOpen) Find.close();
            App.dom.tocSidebar.classList.add("open");
            App.dom.tocSidebar.removeAttribute("inert");
            App.dom.tocSidebar.setAttribute("aria-hidden", "false");
            App.dom.btnToc.classList.add("active");
            App.dom.btnToc.setAttribute("aria-expanded", "true");
            if (isMobileWidth()) App.dom.scrim.hidden = false;
            var first = App.dom.tocSidebar.querySelector("a.toc-link");
            if (first) first.focus();
        },

        closeToc: function () {
            var wasOpen = App.dom.tocSidebar.classList.contains("open");
            App.dom.tocSidebar.classList.remove("open");
            /* The dismissed sheet is out of the tab order and the
               accessibility tree from the moment it starts sliding. */
            App.dom.tocSidebar.setAttribute("inert", "");
            App.dom.tocSidebar.setAttribute("aria-hidden", "true");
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
            if (!file) return;
            var okName = /\.(md|markdown|mdown|mdx|txt)$/i.test(file.name || "");
            var okType = /^text\/|markdown/i.test(file.type || "");
            if (!okName && !okType) {
                UI.toast("Unsupported file — please open .md, .markdown or .mdx", true);
                return;
            }
            if (typeof file.size === "number" && file.size > MAX_IMPORT_BYTES) {
                UI.toast("That file is too large to open (maximum " + App.formatImportLimit() + ")", true);
                return;
            }
            var m = /\.([a-z0-9]+)$/i.exec(file.name || "");
            var context = App.createImportContext("imported", {
                name: file.name || null,
                ext: m ? m[1].toLowerCase() : null,
            });
            App.readLocalFile(file, context).then(function (text) {
                if (!App.operationCanCommit(context)) return App.finishImport(context);
                if (text.indexOf("\u0000") !== -1) {
                    App.finishImport(context);
                    UI.toast("That looks like a binary file, not Markdown", true);
                    return;
                }
                MediaTools.prepare(text).then(function (prepared) {
                    if (!App.operationCanCommit(context)) return App.finishImport(context);
                    App.loadDocument(prepared, "imported", context);
                });
            }).catch(function (err) {
                App.finishImport(context);
                if (err && err.name === "AbortError") return;
                UI.toast("Could not read that file", true);
            });
        },

        formatImportLimit: function () {
            return (MAX_IMPORT_BYTES / (1024 * 1024)) + " MiB";
        },

        readLocalFile: function (file, context) {
            if (typeof file.size !== "number" || !Number.isFinite(file.size) || file.size < 0)
                return Promise.reject(new Error("This file's size could not be verified safely"));
            if (file.size > MAX_IMPORT_BYTES)
                return Promise.reject(new Error("File exceeds import limit"));
            if (file.stream && typeof TextDecoder === "function") {
                return new Promise(function (resolve, reject) {
                    var reader;
                    try { reader = file.stream().getReader(); }
                    catch (err) { reject(err); return; }
                    var decoder = new TextDecoder("utf-8");
                    var chunks = [];
                    var bytes = 0;
                    var abort = function () {
                        try { Promise.resolve(reader.cancel()).catch(function () {}); } catch (e) {}
                        clean();
                        var error = new Error("Import cancelled");
                        error.name = "AbortError";
                        reject(error);
                    };
                    context.cancelRead = abort;
                    if (context.signal) {
                        if (context.signal.aborted) return abort();
                        context.signal.addEventListener("abort", abort, { once: true });
                    }
                    function clean() {
                        if (context.signal) context.signal.removeEventListener("abort", abort);
                        context.cancelRead = null;
                    }
                    function pump() {
                        if (!App.operationCanCommit(context)) { clean(); return abort(); }
                        reader.read().then(function (part) {
                            if (part.done) {
                                chunks.push(decoder.decode());
                                clean();
                                resolve(chunks.join(""));
                                return;
                            }
                            bytes += part.value.byteLength;
                            if (bytes > MAX_IMPORT_BYTES) {
                                clean();
                                try { reader.cancel(); } catch (e) {}
                                reject(new Error("File exceeds import limit"));
                                return;
                            }
                            chunks.push(decoder.decode(part.value, { stream: true }));
                            pump();
                        }, function (err) { clean(); reject(err); });
                    }
                    pump();
                });
            }
            /* FileReader provides an abortable bounded fallback on browsers
               without Blob streams; File.size was checked before allocation. */
            return new Promise(function (resolve, reject) {
                var reader = new FileReader();
                var abort = function () { try { reader.abort(); } catch (e) {} };
                context.cancelRead = abort;
                function clean() {
                    if (context.signal) context.signal.removeEventListener("abort", abort);
                    context.cancelRead = null;
                }
                if (context.signal) {
                    if (context.signal.aborted) { abort(); return; }
                    context.signal.addEventListener("abort", abort, { once: true });
                }
                reader.onload = function () {
                    clean();
                    resolve(String(reader.result || ""));
                };
                reader.onerror = function () {
                    clean();
                    reject(reader.error || new Error("File read failed"));
                };
                reader.onabort = function () {
                    clean();
                    var err = new Error("Import cancelled"); err.name = "AbortError"; reject(err);
                };
                reader.readAsText(file);
            });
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
