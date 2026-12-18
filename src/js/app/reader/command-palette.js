/* Keyboard-driven command palette
 * Dependencies: reader navigation and application actions.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ========================= Palette (R17) =============================== */
    /* Keyboard-first command palette: Ctrl/Cmd+K. Lists commands and the
       current document's sections; filters as you type; arrows + Enter
       execute. */

    var Palette = {
        MAX_ITEMS: 40,
        open: false,
        opener: null,
        filtered: [],
        sel: 0,

        ICON_SECTION:
            '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>',
        ICON_CMD:
            '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline><polyline points="15 18 21 12 15 6"></polyline></svg>',

        init: function () {
            Palette.backdrop = $("palette-backdrop");
            Palette.panel = Palette.backdrop.querySelector(".palette");
            Palette.input = $("palette-input");
            Palette.list = $("palette-list");

            Palette.backdrop.addEventListener("pointerdown", function (e) {
                if (e.target === Palette.backdrop) Palette.close(true);
            });
            Palette.input.addEventListener("input", function () {
                Palette.buildList(Palette.input.value);
            });
            Palette.input.addEventListener("keydown", function (e) {
                if (e.key === "ArrowDown") {
                    e.preventDefault();
                    Palette.move(1);
                } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    Palette.move(-1);
                } else if (e.key === "Enter") {
                    e.preventDefault();
                    Palette.execute(Palette.filtered[Palette.sel]);
                }
            });
            Palette.list.addEventListener("click", function (e) {
                var li = e.target.closest(".palette-item");
                if (!li) return;
                Palette.execute(Palette.filtered[Number(li.dataset.idx)]);
            });
        },

        /* The command set adapts to state: export commands exist only while
           a document is open. */
        commands: function () {
            var cmds = [
                {
                    group: "Commands",
                    label: "Toggle table of contents",
                    hint: "T",
                    run: function () {
                        App.toggleToc();
                    },
                },
                {
                    group: "Commands",
                    label: "Search document",
                    hint: "/",
                    run: function () {
                        Find.show();
                    },
                },
                {
                    group: "Commands",
                    label: "View settings",
                    run: function () {
                        App.openMoreView("view");
                    },
                },
                {
                    group: "Commands",
                    label: "Import a Markdown file…",
                    hint: "Ctrl O",
                    authoringOnly: true,
                    run: function () {
                        App.dom.fileInput.click();
                    },
                },
                {
                    group: "Commands",
                    label: "Toggle light / dark theme",
                    run: function () {
                        var cur = Settings.resolvedTheme();
                        if (Settings.set("theme", cur === "dark" ? "light" : "dark")) {
                            App.syncSettingsUi();
                            if (!Settings.lastPersisted) App.notifyPersistenceFailure();
                        }
                    },
                },
                {
                    group: "Commands",
                    label: "Keyboard shortcuts",
                    hint: "?",
                    run: function () {
                        Help.openHelp();
                    },
                },
                {
                    group: "Commands",
                    label: "Back to top",
                    run: function () {
                        Nav.goTop();
                    },
                },
            ];
            if (App.current) {
                cmds.push(
                    {
                        group: "Commands",
                        label: "Copy Markdown",
                        run: function () {
                            Exporter.copyText(App.current.source, "Markdown copied");
                        },
                    },
                    {
                        group: "Commands",
                        label: "Copy rendered text",
                        run: function () {
                            Exporter.copyText(
                                Exporter.renderedText(),
                                "Rendered text copied",
                            );
                        },
                    },
                    {
                        group: "Commands",
                        label: Exporter.downloadLabel(),
                        run: function () {
                            Exporter.download();
                        },
                    },
                    {
                        group: "Commands",
                        label: "Export standalone HTML",
                        run: function () {
                            Exporter.exportHTML();
                        },
                    },
                    {
                        group: "Commands",
                        label: "Export publishable HTML",
                        authoringOnly: true,
                        run: function () {
                            Exporter.exportPublication();
                        },
                    },
                    {
                        group: "Commands",
                        label: "Edit HTML metadata",
                        authoringOnly: true,
                        run: function () {
                            Meta.openEditor();
                        },
                    },
                    {
                        group: "Commands",
                        label: "Print / save as PDF",
                        run: function () {
                            Exporter.printDoc();
                        },
                    },
                );
            }
            return cmds;
        },

        items: function () {
            var items = Palette.commands();
            if (window.MDWB_PUB) {
                items = items.filter(function (item) { return !item.authoringOnly; });
            }

            if (App.state === "reading" && Nav.headings.length) {
                Nav.headings.slice(0, 60).forEach(function (h) {
                    items.push({
                        group: "Sections",
                        label: h.text,
                        level: h.level,
                        id: h.id,
                        icon: Palette.ICON_SECTION,
                        run: function () {
                            Nav.goTo(h.id);
                        },
                    });
                });
            }
            return items;
        },

        score: function (item, q) {
            if (!q) return 1;
            var label = item.label.toLowerCase();
            var idx = label.indexOf(q);
            if (idx === 0) return 100;
            if (idx > 0) {
                if (/[\s/:]/.test(label.charAt(idx - 1))) return 80;
                return 60;
            }
            /* Subsequence fallback */
            var li = 0;
            for (var i = 0; i < q.length; i++) {
                li = label.indexOf(q.charAt(i), li);
                if (li === -1) return 0;
                li++;
            }
            return 10;
        },

        buildList: function (q) {
            q = String(q || "").trim().toLowerCase();
            var all = Palette.items();
            Palette.filtered = all
                .map(function (it) {
                    return { it: it, s: Palette.score(it, q) };
                })
                .filter(function (r) {
                    return r.s > 0;
                })
                .sort(function (a, b) {
                    return b.s - a.s;
                })
                .slice(0, Palette.MAX_ITEMS)
                .map(function (r) {
                    return r.it;
                });
            Palette.sel = 0;

            Palette.list.innerHTML = "";
            if (!Palette.filtered.length) {
                var empty = document.createElement("li");
                empty.className = "palette-empty";
                empty.textContent = q
                    ? "Nothing matches \u201c" + q + "\u201d"
                    : "No commands available";
                Palette.list.appendChild(empty);
                Palette.input.setAttribute("aria-activedescendant", "");
                return;
            }

            var lastGroup = null;
            Palette.filtered.forEach(function (item, i) {
                if (item.group !== lastGroup) {
                    lastGroup = item.group;
                    var g = document.createElement("li");
                    g.className = "palette-group";
                    g.textContent = item.group;
                    Palette.list.appendChild(g);
                }
                var li = document.createElement("li");
                li.className = "palette-item";
                li.setAttribute("role", "option");
                li.id = "pi-" + i;
                li.dataset.idx = String(i);
                li.setAttribute(
                    "aria-selected",
                    i === Palette.sel ? "true" : "false",
                );
                li.insertAdjacentHTML("beforeend", item.icon || Palette.ICON_CMD);
                var lab = document.createElement("span");
                lab.className = "p-label";
                lab.textContent = item.label;
                if (item.level)
                    lab.style.marginLeft = (item.level - 1) * 12 + "px";
                li.appendChild(lab);
                if (item.hint) {
                    var hint = document.createElement("span");
                    hint.className = "p-hint kbd";
                    hint.textContent = item.hint;
                    li.appendChild(hint);
                }
                Palette.list.appendChild(li);
            });

            Palette.input.setAttribute("aria-activedescendant", "pi-0");
        },

        move: function (dir) {
            if (!Palette.filtered.length) return;
            var n = Palette.filtered.length;
            Palette.sel = (Palette.sel + dir + n) % n;
            Array.prototype.forEach.call(
                Palette.list.querySelectorAll(".palette-item"),
                function (li, i) {
                    li.setAttribute(
                        "aria-selected",
                        i === Palette.sel ? "true" : "false",
                    );
                },
            );
            var active = Palette.list.querySelector(
                '#pi-' + Palette.sel,
            );
            if (active) {
                try {
                    active.scrollIntoView({ block: "nearest" });
                } catch (e) {}
                Palette.input.setAttribute(
                    "aria-activedescendant",
                    active.id,
                );
            }
        },

        openPalette: function () {
            if (Palette.open) return;
            Lightbox.close();
            App.setToolbarHidden(false);
            App.closePopovers();
            Find.close();
            Palette.opener = document.activeElement;
            Palette.open = true;
            Palette.backdrop.hidden = false;
            Palette.input.value = "";
            Palette.buildList("");
            Palette.input.focus();
        },

        close: function (refocus) {
            if (!Palette.open) return;
            Palette.open = false;
            /* State settles now; the surface fades out (UI.hideAnimated,
               1.9.5) and hides itself where animations can run. */
            UI.hideAnimated(Palette.backdrop, function () {
                Palette.backdrop.hidden = true;
            }, [{ opacity: 1 }, { opacity: 0 }], 130);
            if (refocus && Palette.opener && Palette.opener.focus) {
                try {
                    Palette.opener.focus();
                } catch (e) {}
            }
            Palette.opener = null;
        },

        execute: function (item) {
            if (!item || typeof item.run !== "function") return;
            Palette.close(false);
            item.run();
        },

        state: function () {
            return {
                open: Palette.open,
                count: Palette.filtered.length,
            };
        },
    };

