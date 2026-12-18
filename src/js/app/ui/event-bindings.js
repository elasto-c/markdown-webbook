/* Toolbar, document-menu, keyboard and drag/drop event bindings
 * Dependencies: application/controller.js and the UI/reader/document modules.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    App.bindChrome = function () {
            App.dom.btnToc.addEventListener("click", App.toggleToc);
            App.dom.scrim.addEventListener("click", App.closeToc);
            App.dom.btnMore.addEventListener("click", App.toggleMore);
            App.dom.moreMenu.addEventListener("click", function (e) {
                var back = e.target.closest("[data-menu-back]");
                if (back) {
                    App.showMoreView("home");
                    return;
                }
                var route = e.target.closest("[data-menu-view]");
                if (route) App.showMoreView(route.getAttribute("data-menu-view"), route);
            });
            App.dom.btnOpenEmpty.addEventListener("click", function () {
                App.dom.fileInput.click();
            });
            App.dom.btnPasteEmpty.addEventListener("click", function () {
                /* Keep readText() inside this direct user-gesture call stack. */
                App.pasteFromClipboard();
            });
            App.dom.btnUrlEmpty.addEventListener("click", function () {
                OpenUrl.openEditor();
            });

            App.dom.fileInput.addEventListener(
                "change",
                function () {
                    if (App.dom.fileInput.files.length)
                        App.handleFile(App.dom.fileInput.files[0]);
                    App.dom.fileInput.value = "";
                },
            );

            /* Document menu: import, url import, metadata, export suite
               (R14, 1.8.0) and the publication preference. Published
               replicas strip the authoring items (mi-open / mi-open-url /
               mi-meta / mi-export / mi-pubmenu), so those bindings must
               tolerate absence — removed, not hidden. */
            var bindMenuItem = function (id, fn) {
                var el = $(id);
                if (el) el.addEventListener("click", fn);
            };
            bindMenuItem("mi-open", function () {
                App.closePopovers();
                App.dom.fileInput.click();
            });
            bindMenuItem("mi-open-url", function () {
                App.closePopovers(true);
                OpenUrl.openEditor();
            });
            bindMenuItem("mi-paste", function () {
                App.closePopovers();
                App.pasteFromClipboard();
            });
            bindMenuItem("mi-meta", function () {
                App.closePopovers(true);
                Meta.openEditor();
            });
            $("mi-share").addEventListener("click", function () {
                App.closePopovers();
                App.shareDocument();
            });
            $("mi-copy-md").addEventListener("click", function () {
                App.closePopovers();
                /* Copy Markdown embeds the same effective-metadata block
                   as Download .md (1.9.4): document properties travel
                   with the text however it leaves the app. */
                if (App.current)
                    Exporter.copyText(Exporter.markdownExport(), "Markdown copied");
            });
            $("mi-copy-text").addEventListener("click", function () {
                App.closePopovers();
                if (App.current)
                    Exporter.copyText(
                        Exporter.renderedText(),
                        "Rendered text copied",
                    );
            });
            $("mi-download").addEventListener("click", function () {
                App.closePopovers();
                Exporter.download();
            });
            bindMenuItem("mi-export", function () {
                App.closePopovers();
                Exporter.exportHTML();
            });
            bindMenuItem("mi-publish", function () {
                App.closePopovers();
                Exporter.exportPublication();
            });
            $("mi-print").addEventListener("click", function () {
                App.closePopovers();
                Exporter.printDoc();
            });
            bindMenuItem("mi-pubmenu", function () {
                App.togglePubMenu();
            });
            bindMenuItem("mi-strip", function () {
                App.toggleStripMedia();
            });

            /* Command and Shortcuts retain their existing implementations. */
            $("mi-palette").addEventListener("click", function () {
                App.closePopovers(true);
                Palette.openPalette();
            });
            $("mi-shortcuts-menu").addEventListener("click", function () {
                App.closePopovers(true);
                Help.openHelp();
            });

            /* Reader settings: segmented buttons, one delegate (R11).
               Raw HTML is the one setting that changes rendering output, so
               it re-renders the current document in place (scroll kept) —
               it used to be mirrored by a per-document doc-menu toggle,
               which was removed as redundant. */
            App.dom.aaPopover.addEventListener("click", function (e) {
                var btn = e.target.closest(".seg button");
                if (!btn) return;
                var key = btn.closest(".seg").getAttribute("data-setting");
                var prev = Settings.get(key);
                if (!Settings.set(key, btn.getAttribute("data-value"))) return;
                App.syncSettingsUi();
                if (!Settings.lastPersisted) App.notifyPersistenceFailure();
                if (key === "autoHide") {
                    App.resetToolbarScroll(window.scrollY || 0);
                    if (Settings.get("autoHide") === "off") App.setToolbarHidden(false);
                }
                if (
                    key === "rawHtml" &&
                    App.current &&
                    prev !== Settings.get(key)
                ) {
                    /* Keep the reader exactly where they are: pin the live
                       position (never the throttled save or the URL hash),
                       then re-render in place. */
                    App._keepScrollY = window.scrollY || 0;
                    Nav.saveScrollNow();
                    App._skipConfirm = true;
                    App.loadDocument(App.current.source, "reloaded");
                    UI.toast(
                        Settings.get("rawHtml") === "strip"
                            ? "Raw HTML is now stripped"
                            : "Raw HTML is now sanitised",
                    );
                }
            });

            /* Popovers close on outside pointer press */
            document.addEventListener("pointerdown", function (e) {
                if (!App.activePopover) return;
                var t = App.activePopover.trigger;
                if (App.activePopover.pop.contains(e.target)) return;
                if (t && (e.target === t || t.contains(e.target))) return;
                App.closePopovers(false);
            });

            /* Intentional top-edge reveal supports pointer and touch. The
               scroll direction/threshold logic remains in Nav's rAF path. */
            document.addEventListener("pointermove", function (e) {
                if (App.toolbarHidden && e.clientY <= 18) {
                    App.setToolbarHidden(false);
                    App.resetToolbarScroll(window.scrollY || 0);
                }
            }, { passive: true });
            document.addEventListener("pointerdown", function (e) {
                if (App.toolbarHidden && e.clientY <= 24) {
                    App.setToolbarHidden(false);
                    App.resetToolbarScroll(window.scrollY || 0);
                }
            }, { passive: true });

            /* Task-list checkboxes (M0 0.3): instant toggle, persisted per
               document + item index. No re-render, so reading position is
               untouched; the Markdown source is never rewritten. */
            App.dom.content.addEventListener("change", function (e) {
                var box = e.target;
                if (!box.classList || !box.classList.contains("task-checkbox"))
                    return;
                if (!App.current) return;
                var idx = box.getAttribute("data-task-index");
                if (idx == null) return;
                var tasks = DocPref.get(App.current.id, "tasks", {}) || {};
                tasks[idx] = !!box.checked;
                if (!DocPref.set(App.current.id, "tasks", tasks))
                    App.notifyPersistenceFailure();
            });

            /* Content clicks (delegated, one listener, M1 1.1): per-block
               code toolbar, heading permalinks, and the image lightbox
               trigger (M5A). Order matters: block controls first, then the
               permalink, then images — links containing images always win. */
            App.dom.content.addEventListener("click", function (e) {
                var collapseBtn = e.target.closest(".collapse-code-btn");
                if (collapseBtn) {
                    Enhancer.toggleCollapse(collapseBtn);
                    return;
                }
                var wrapBtn = e.target.closest(".wrap-code-btn");
                if (wrapBtn) {
                    Enhancer.toggleWrap(wrapBtn);
                    return;
                }
                var copyBtn = e.target.closest(".copy-code-btn");
                if (copyBtn) {
                    var wrapper = copyBtn.closest(".code-wrapper");
                    var code = wrapper && wrapper.querySelector("pre code");
                    if (code) {
                        Exporter.copyText(code.innerText, "Code copied");
                        copyBtn.textContent = "Copied";
                        copyBtn.classList.add("is-copied");
                        setTimeout(function () {
                            copyBtn.textContent = "Copy";
                            copyBtn.classList.remove("is-copied");
                        }, 1500);
                    }
                    return;
                }
                var anchor = e.target.closest("a.h-anchor");
                if (anchor) {
                    e.preventDefault();
                    var id = (anchor.getAttribute("href") || "#").slice(1);
                    try {
                        history.replaceState(
                            null,
                            "",
                            "#" + encodeURIComponent(id),
                        );
                    } catch (err) {}
                    var base = String(window.location.href || "").split("#")[0];
                    Exporter.copyText(base + "#" + id, "Link copied");
                    return;
                }
                /* Any media element opens the viewer (1.9.5): images,
                   GIFs and videos, never inside links — the link wins. */
                var media = e.target.closest("img, video");
                if (media && !media.closest("a") && App.state === "reading") {
                    Lightbox.openFor(media);
                }
            });

            /* Table drag-to-scroll: the scrollers hide their scrollbars,
               so give mouse users the gesture back — press and drag
               sideways to pan a wide table (touch already pans natively).
               The drag is direction-locked, so vertical moves keep
               selecting text, and a genuine drag swallows the trailing
               click so links and permalinks never fire mid-pan. */
            var tableDrag = null;
            var tableDragClick = false;
            App.dom.content.addEventListener("pointerdown", function (e) {
                if (e.pointerType !== "mouse" || e.button !== 0) return;
                var w =
                    e.target.closest && e.target.closest(".table-scroll");
                if (!w || w.scrollWidth <= w.clientWidth + 1) return;
                tableDrag = {
                    w: w,
                    id: e.pointerId,
                    x: e.clientX,
                    y: e.clientY,
                    sl: w.scrollLeft,
                    locked: false,
                    moved: false,
                };
            });
            document.addEventListener(
                "pointermove",
                function (e) {
                    if (!tableDrag || e.pointerId !== tableDrag.id) return;
                    var dx = e.clientX - tableDrag.x;
                    var dy = e.clientY - tableDrag.y;
                    if (!tableDrag.locked) {
                        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
                        if (Math.abs(dx) <= Math.abs(dy)) {
                            tableDrag = null; /* vertical intent: selection */
                            return;
                        }
                        tableDrag.locked = true;
                        try {
                            window.getSelection().removeAllRanges();
                        } catch (err) {}
                    }
                    tableDrag.moved = true;
                    tableDrag.w.scrollLeft = tableDrag.sl - dx;
                    e.preventDefault();
                },
                { passive: false },
            );
            function endTableDrag(e) {
                if (!tableDrag || (e && e.pointerId !== tableDrag.id)) return;
                var wasDrag = tableDrag.moved && tableDrag.locked;
                tableDrag = null;
                if (wasDrag) {
                    tableDragClick = true;
                    setTimeout(function () {
                        tableDragClick = false;
                    }, 0);
                }
            }
            document.addEventListener("pointerup", endTableDrag);
            document.addEventListener("pointercancel", endTableDrag);

            /* Keep the static overflow cue synchronized as the reader pans. */
            App.dom.content.addEventListener("scroll", function (e) {
                var scroller = e.target;
                if (scroller && scroller.classList && scroller.classList.contains("table-scroll"))
                    Enhancer.updateTableAffordance(scroller);
            }, true);

            /* A late image inside a table can change its intrinsic width. Re-measure
               only the affected wrapper instead of rescanning the whole document. */
            App.dom.content.addEventListener("load", function (e) {
                var image = e.target;
                if (!image || image.tagName !== "IMG" || !image.closest) return;
                var wrapper = image.closest(".table-wrapper");
                if (wrapper) Enhancer.settleTables(wrapper);
            }, true);

            /* Re-settle pinned tables when the reading measure changes. */
            var settleTimer = null;
            window.addEventListener("resize", function () {
                if (settleTimer) clearTimeout(settleTimer);
                settleTimer = setTimeout(function () {
                    settleTimer = null;
                    Enhancer.settleTables(App.dom.content);
                    Tables.settle(App.dom.content);
                }, 150);
            });
            App.dom.content.addEventListener(
                "click",
                function (e) {
                    if (tableDragClick) {
                        e.preventDefault();
                        e.stopPropagation();
                    }
                },
                true,
            );

            /* Reload button lives outside boot's try/catch so it always binds */
            var reload = $("btn-reload");
            if (reload)
                reload.addEventListener("click", function () {
                    window.location.reload();
                });

            /* Keyboard layer (§8, R17, R19): Esc priority lightbox > palette >
               url-open > metadata > help > find > popover > drawer; Tab traps
               whichever overlay is open; Ctrl/Cmd+K palette, Ctrl/Cmd+F search,
               Ctrl/Cmd+O open file, / search, ? shortcut map, T contents.
               Single letters need no modifier and never fire while typing. */
            document.addEventListener("keydown", function (e) {
                if (e.key === "Escape") {
                    if (Lightbox.open) {
                        e.preventDefault();
                        Lightbox.onEscape();
                        return;
                    }
                    if (Palette.open) {
                        e.preventDefault();
                        Palette.close(true);
                        return;
                    }
                    if (OpenUrl.open) {
                        e.preventDefault();
                        OpenUrl.cancel();
                        return;
                    }
                    if (Meta.open) {
                        e.preventDefault();
                        /* Escape first backs out of the editing state. A
                           second Escape dismisses the properties dialog. */
                        if (Meta.mode === "edit") Meta.cancelEdit();
                        else Meta.close();
                        return;
                    }
                    if (Help.open) {
                        e.preventDefault();
                        Help.close();
                        return;
                    }
                    if (Find.isOpen) {
                        e.preventDefault();
                        Find.close();
                        return;
                    }
                    if (App.activePopover) {
                        e.preventDefault();
                        App.closePopovers(true);
                        return;
                    }
                    if (App.dom.tocSidebar.classList.contains("open")) {
                        e.preventDefault();
                        App.closeToc();
                    }
                    return;
                }

                if ((e.ctrlKey || e.metaKey) && !e.altKey) {
                    var k = e.key.toLowerCase();
                    if (k === "k") {
                        e.preventDefault();
                        if (Palette.open) Palette.close(true);
                        else Palette.openPalette();
                        return;
                    }
                    if (k === "f") {
                        e.preventDefault();
                        if (Find.isOpen) {
                            Find.input.focus();
                            Find.input.select();
                        } else Find.show();
                        return;
                    }
                    if (k === "o") {
                        /* Published replicas (window.MDWB_PUB) have no
                           open-file shortcut: the row is gone from the Help
                           map and the listener is not installed, so Ctrl+O
                           falls through untouched. */
                        if (!window.MDWB_PUB) {
                            e.preventDefault();
                            App.dom.fileInput.click();
                        }
                        return;
                    }
                    if (k === "v" && e.shiftKey) {
                        /* Paste from clipboard (1.8.2): the same guarded
                           flow as the doc-menu item — every outcome, from
                           a rendered document to a denied clipboard, is
                           announced with a toast. Publications drop the
                           Help row and skip the listener entirely, and
                           inside an editable control the browser's own
                           paste-as-plain-text stays native. */
                        if (!window.MDWB_PUB && !App.typingTarget(e.target)) {
                            e.preventDefault();
                            App.pasteFromClipboard();
                        }
                        return;
                    }
                    return; /* other browser shortcuts stay untouched */
                }
                if (e.ctrlKey || e.metaKey || e.altKey) return;

                if (e.key === "Tab") {
                    /* While a video plays or sits fullscreen, the browser's
                       native player owns every key, Tab included (Gallery
                       Mode's ownership rule). */
                    if (Lightbox.open && Lightbox.nativeVideoOwnsInteraction())
                        return;
                    var container = Lightbox.open
                        ? Lightbox.el
                        : Palette.open
                        ? Palette.panel
                        : Meta.open
                          ? Meta.panel
                          : OpenUrl.open
                            ? OpenUrl.panel
                            : Help.open
                              ? Help.panel
                              : App.activePopover
                                ? App.activePopover.pop
                                : App.dom.tocSidebar.classList.contains("open")
                                  ? App.dom.tocSidebar
                                  : null;
                    if (!container) return;
                    var focusables = Array.prototype.filter.call(
                        container.querySelectorAll(
                            'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [contenteditable="true"]',
                        ),
                        function (node) {
                            /* Ignore controls inside a hidden dialog view. The
                               metadata panel now switches between read and edit
                               states without removing either field set. */
                            var parent = node;
                            while (parent && parent !== container) {
                                if (parent.hidden || parent.getAttribute("aria-hidden") === "true") return false;
                                parent = parent.parentElement;
                            }
                            return parent === container;
                        },
                    );
                    if (!focusables.length) return;
                    var first = focusables[0];
                    var last = focusables[focusables.length - 1];
                    if (e.shiftKey && document.activeElement === first) {
                        e.preventDefault();
                        last.focus();
                    } else if (
                        !e.shiftKey &&
                        document.activeElement === last
                    ) {
                        e.preventDefault();
                        first.focus();
                    }
                    return;
                }

                /* Viewer keys (1.9.5, Gallery Mode 1:1): while the media
                   viewer is open it owns the keyboard — its own map
                   handles navigation, zoom, download, the information
                   panel and the chrome, and a playing/fullscreen video's
                   native player takes every key untouched. */
                if (Lightbox.open) {
                    Lightbox.onKey(e);
                    return;
                }

                if (e.key.length !== 1) return;
                if (App.typingTarget(e.target)) return;
                if (e.key === "/") {
                    if (App.state === "reading" && !Find.isOpen) {
                        e.preventDefault();
                        Find.show();
                    }
                } else if (e.key === "?") {
                    e.preventDefault();
                    Help.toggle();
                } else if (e.key === "t" || e.key === "T") {
                    /* No Find guard: opening the contents drawer now closes
                       an open search layer (mutual exclusion, 1.8.0). */
                    if (!Help.open) App.toggleToc();
                }
            });

            /* Printing with highlights on would print them — clear before,
               re-run after if the search is still open; the lightbox is
               dismissed so a print run never captures overlay state (R14,
               M0 0.4). The same hooks carry the print presentation itself:
               the stylesheet has no media queries, so data-printing on the
               root switches in the paged rules (every print path — menu
               item, Ctrl/Cmd+P, browser command — fires beforeprint). The
               printed pages are the document itself, with its semantic
               h1–h6 headings — no contents page is rendered. */
            window.addEventListener("beforeprint", function () {
                document.documentElement.setAttribute("data-printing", "true");
                Lightbox.close();
                Meta.close();
                if (Find.isOpen) Find.reset();
            });
            window.addEventListener("afterprint", function () {
                document.documentElement.removeAttribute("data-printing");
                if (Find.isOpen && Find.input.value)
                    Find.run(Find.input.value);
            });

            /* Import: drag & drop (R3) */
            var dragDepth = 0;
            function hasFiles(e) {
                return (
                    e.dataTransfer &&
                    Array.prototype.indexOf.call(
                        e.dataTransfer.types || [],
                        "Files",
                    ) !== -1
                );
            }
            document.addEventListener("dragenter", function (e) {
                if (!hasFiles(e)) return;
                e.preventDefault();
                dragDepth++;
                UI.showDrop();
            });
            document.addEventListener("dragover", function (e) {
                if (hasFiles(e)) e.preventDefault();
            });
            document.addEventListener("dragleave", function () {
                dragDepth = Math.max(0, dragDepth - 1);
                if (!dragDepth) UI.hideDrop();
            });
            document.addEventListener("drop", function (e) {
                e.preventDefault();
                dragDepth = 0;
                UI.hideDrop();
                var files = e.dataTransfer && e.dataTransfer.files;
                if (files && files.length) {
                    App.handleFile(files[0]);
                    return;
                }
                var text =
                    e.dataTransfer && e.dataTransfer.getData("text/plain");
                if (text && text.trim()) {
                    /* Dragged text rides the same media pass as the
                       clipboard — it carries the same payload (1.8.1). */
                    App.importPasted(text);
                }
            });

            /* Import: paste while the empty state is showing was removed
               (1.8.0) — the behaviour never worked reliably and the welcome
               document no longer advertises it. */

            /* Recovery guard: only armed when a document could not persist */
            window.addEventListener("beforeunload", function (e) {
                if (App.persistFailed && App.current) {
                    e.preventDefault();
                    e.returnValue = "";
                }
            });
    };
