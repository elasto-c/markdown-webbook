/* Table of contents, scrollspy and reading progress
 * Dependencies: the application document lifecycle.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ============================== Nav (R6) =============================== */

    var Nav = {
        headings: [],
        activeId: null,
        _branchId: 0,

        /* Interactive TOC labels stay on one line (CSS ellipsizes them);
           600 characters is a defensive ceiling so a pathological heading
           cannot produce a single unbroken megabyte line. The print
           contents keep full labels. */
        TOC_LABEL_LIMIT: 600,

        /* Desktop drawer resizing: the width lives in --toc-width on the
           root so CSS stays the single layout source; the user's dragged
           width persists next to the other mdwb: records. The drawer can
           span up to the viewport's centre — never further. */
        TOC_WIDTH_MIN: 240,
        TOC_WIDTH_STEP: 16,
        TOC_WIDTH_STEP_LARGE: 64,
        tocWidth: 300,

        /* The ceiling is measured, not fixed: the outline can grow with
           large screens but never crosses the middle of the page. */
        tocMaxWidth: function () {
            return Math.max(
                Nav.TOC_WIDTH_MIN,
                Math.round((window.innerWidth || 1024) / 2),
            );
        },

        applyTocWidth: function (width) {
            var clamped = Math.min(
                Nav.tocMaxWidth(),
                Math.max(Nav.TOC_WIDTH_MIN, Math.round(Number(width) || 0)),
            );
            Nav.tocWidth = clamped;
            try {
                document.documentElement.style.setProperty(
                    "--toc-width",
                    clamped + "px",
                );
            } catch (e) {}
            /* The grip is a separator: its value triple mirrors every
               width change for assistive technology. */
            var handle = $("toc-resize");
            if (handle) {
                handle.setAttribute("aria-valuenow", String(clamped));
                handle.setAttribute(
                    "aria-valuemax",
                    String(Nav.tocMaxWidth()),
                );
            }
            return clamped;
        },

        persistTocWidth: function () {
            try {
                localStorage.setItem("mdwb:tocWidth", String(Nav.tocWidth));
            } catch (e) {}
        },

        restoreTocWidth: function () {
            var saved = null;
            try {
                saved = parseInt(localStorage.getItem("mdwb:tocWidth"), 10);
            } catch (e) {}
            if (Number.isFinite(saved)) Nav.applyTocWidth(saved);
        },

        bindTocResize: function () {
            var handle = $("toc-resize");
            if (!handle) return;
            var startX = 0;
            var startWidth = 0;
            var dragging = false;

            handle.addEventListener("pointerdown", function (e) {
                dragging = true;
                startX = e.clientX;
                startWidth = Nav.tocWidth;
                document.documentElement.setAttribute("data-toc-resizing", "true");
                try {
                    handle.setPointerCapture(e.pointerId);
                } catch (err) {}
                e.preventDefault();
            });
            handle.addEventListener("pointermove", function (e) {
                if (!dragging) return;
                /* The grip rides the drawer's right edge: moving the
                   pointer right widens it. */
                Nav.applyTocWidth(startWidth + (e.clientX - startX));
            });
            var finish = function (e) {
                if (!dragging) return;
                dragging = false;
                document.documentElement.removeAttribute("data-toc-resizing");
                try {
                    handle.releasePointerCapture(e.pointerId);
                } catch (err) {}
                Nav.persistTocWidth();
            };
            handle.addEventListener("pointerup", finish);
            handle.addEventListener("pointercancel", finish);

            /* A viewport that shrinks below twice the drawer's width
               re-clamps it live so the outline never crosses the middle
               of the screen. The stored preference is left alone: a
               later, larger window restores it. */
            window.addEventListener("resize", function () {
                if (Nav.tocWidth > Nav.tocMaxWidth()) Nav.applyTocWidth(Nav.tocWidth);
            });

            /* Keyboard parity for the grip: ←/→ nudge the width in steps
               (Shift widens the step), Home/End jump to the limits. */
            handle.addEventListener("keydown", function (e) {
                var width = null;
                if (e.key === "ArrowRight")
                    width = Nav.tocWidth + (e.shiftKey ? Nav.TOC_WIDTH_STEP_LARGE : Nav.TOC_WIDTH_STEP);
                else if (e.key === "ArrowLeft")
                    width = Nav.tocWidth - (e.shiftKey ? Nav.TOC_WIDTH_STEP_LARGE : Nav.TOC_WIDTH_STEP);
                else if (e.key === "Home") width = Nav.TOC_WIDTH_MIN;
                else if (e.key === "End") width = Nav.tocMaxWidth();
                else return;
                e.preventDefault();
                Nav.applyTocWidth(width);
                Nav.persistTocWidth();
            });
        },

        /* Build the existing heading hierarchy once from Enhancer's records.
           Both the interactive outline and print contents use this function,
           so skipped heading levels and generated IDs cannot drift apart. */
        buildHeadingList: function (headings, listClass, linkClass, maxLabel) {
            var rootUl = document.createElement("ul");
            rootUl.className = listClass || "toc-list";
            var stack = [{ level: 0, ul: rootUl, li: null }];

            headings.forEach(function (h) {
                while (
                    stack.length > 1 &&
                    stack[stack.length - 1].level >= h.level
                ) {
                    stack.pop();
                }
                var parent = stack[stack.length - 1];
                var targetUl = parent.ul;

                /* A deeper heading belongs to the nearest preceding heading
                   with a lower level. Missing levels never create placeholders. */
                if (h.level > parent.level && parent.li) {
                    var sub = parent.li.querySelector(":scope > ul");
                    if (!sub) {
                        sub = document.createElement("ul");
                        sub.className = listClass || "toc-list";
                        parent.li.appendChild(sub);
                    }
                    targetUl = sub;
                }

                var li = document.createElement("li");
                /* The level travels with the item: the interactive
                   outline colours top-level rows more strongly, and the
                   print contents simply ignore it. */
                li.setAttribute("data-level", String(h.level));
                var a = document.createElement("a");
                a.className = linkClass || "toc-link";
                a.href = "#" + h.id;
                if (maxLabel && h.text.length > maxLabel) {
                    /* Truncated labels keep the full title on hover. */
                    a.textContent = h.text.slice(0, maxLabel - 1) + "…";
                    a.title = h.text;
                } else {
                    a.textContent = h.text;
                }
                a.dataset.target = h.id;
                li.appendChild(a);
                targetUl.appendChild(li);
                stack.push({ level: h.level, ul: targetUl, li: li });
            });

            return rootUl;
        },

        nextBranchId: function () {
            var id;
            do {
                this._branchId += 1;
                id = "mdwb-toc-branch-" + this._branchId;
            } while (document.getElementById(id));
            return id;
        },

        /* Turn the heading list into the interactive outline: each row is
           an icon slot (a filled chevron button for parents, a leaf dot
           for leaves) followed by the one-line link; a parent's children
           live in a measured grid wrapper that animates its rows between
           1fr and 0fr, so disclosure never toggles [hidden] and never
           strands focus (the wrapper also gains inert while collapsed). */
        addBranchControls: function (rootUl) {
            var items = rootUl.querySelectorAll("li");
            Array.prototype.forEach.call(items, function (li) {
                var link = li.querySelector(":scope > a.toc-link");
                var branch = li.querySelector(":scope > ul");
                if (!link) return;

                var row = document.createElement("div");
                row.className = "toc-row";
                li.insertBefore(row, link);

                if (!branch) {
                    li.classList.add("toc-item");
                    /* Leaf rows still reserve the icon column so sibling
                       labels align whether or not a row can expand. */
                    var marker = document.createElement("span");
                    marker.className = "toc-leaf-slot";
                    marker.setAttribute("aria-hidden", "true");
                    row.appendChild(marker);
                    row.appendChild(link);
                    return;
                }

                li.classList.add("toc-item", "has-children");
                branch.classList.add("toc-children");
                branch.id = Nav.nextBranchId();

                var toggle = document.createElement("button");
                toggle.type = "button";
                toggle.className = "toc-toggle";
                toggle.setAttribute("aria-expanded", "true");
                toggle.setAttribute("aria-controls", branch.id);
                toggle.setAttribute("aria-label", "Collapse section: " + link.textContent);
                toggle.title = "Collapse section";
                toggle.innerHTML =
                    '<svg class="toc-chevron" viewBox="0 0 12 12" aria-hidden="true">' +
                    '<path d="M2.75 4.5L6 7.75 9.25 4.5"></path></svg>';
                row.appendChild(toggle);
                row.appendChild(link);

                /* A collapsed parent that hides the active heading shows
                   an accent dot at the row's end (purely indicative). */
                var activeDot = document.createElement("span");
                activeDot.className = "toc-active-dot";
                activeDot.setAttribute("aria-hidden", "true");
                row.appendChild(activeDot);

                var wrap = document.createElement("div");
                wrap.className = "toc-children-wrap";
                wrap.id = branch.id + "-wrap";
                var inner = document.createElement("div");
                inner.className = "toc-children-inner";
                inner.appendChild(branch);
                wrap.appendChild(inner);
                li.appendChild(wrap);
            });
        },

        /* One place decides what "collapsed" means: the class drives the
           grid animation, the wrapper's inert/aria-hidden state keeps the
           collapsed subtree out of focus order and the a11y tree, and the
           button's expanded state stays in sync. */
        setItemCollapsed: function (item, collapsed) {
            if (!item || !item.classList.contains("toc-item")) return;
            item.classList.toggle("is-collapsed", collapsed);
            var wrap = item.querySelector(":scope > .toc-children-wrap");
            var toggle = item.querySelector(":scope > .toc-row > .toc-toggle");
            var link = item.querySelector(":scope > .toc-row > a.toc-link");
            var label = link ? link.textContent : "section";
            if (wrap) {
                if (collapsed) {
                    wrap.setAttribute("aria-hidden", "true");
                    wrap.setAttribute("inert", "");
                } else {
                    wrap.removeAttribute("aria-hidden");
                    wrap.removeAttribute("inert");
                }
            }
            if (toggle) {
                toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
                toggle.setAttribute(
                    "aria-label",
                    (collapsed ? "Expand section: " : "Collapse section: ") + label,
                );
                toggle.title = collapsed ? "Expand section" : "Collapse section";
            }
        },

        toggleBranch: function (item) {
            if (!item || !item.classList.contains("toc-item")) return;
            var collapsed = !item.classList.contains("is-collapsed");
            /* If keyboard focus is inside the subtree, return it to the
               disclosure before hiding descendants so focus is never
               stranded on an inert node. */
            if (collapsed) {
                var wrap = item.querySelector(":scope > .toc-children-wrap");
                var toggle = item.querySelector(":scope > .toc-row > .toc-toggle");
                if (wrap && wrap.contains(document.activeElement) && toggle) {
                    toggle.focus();
                }
            }
            Nav.setItemCollapsed(item, collapsed);
            Nav.syncCollapseAllControl();
            Nav.syncActiveIndicators();
        },

        /* Collapse-all (header control): every parent flips together;
           the control then advertises the opposite action. */
        setAllCollapsed: function (collapsed) {
            var parents = $("toc-content").querySelectorAll("li.toc-item.has-children");
            Array.prototype.forEach.call(parents, function (item) {
                Nav.setItemCollapsed(item, collapsed);
            });
            Nav.syncCollapseAllControl();
            Nav.syncActiveIndicators();
        },

        syncCollapseAllControl: function () {
            var button = $("toc-collapse-all");
            if (!button) return;
            var parents = $("toc-content").querySelectorAll("li.toc-item.has-children");
            var allCollapsed = parents.length > 0 &&
                Array.prototype.every.call(parents, function (item) {
                    return item.classList.contains("is-collapsed");
                });
            var action = allCollapsed ? "Expand all headings" : "Collapse all headings";
            button.setAttribute("aria-label", action);
            button.title = action;
            button.classList.toggle("is-expand", allCollapsed);
        },

        /* Active-heading indication without auto-expansion: the active
           row turns the accent colour on its marker and label; a
           collapsed parent that currently hides the active heading gets a
           trailing accent dot so the reader knows where it went. The
           drawer never re-opens a branch the reader chose to close. */
        syncActiveIndicators: function () {
            var content = $("toc-content");
            if (!content) return;
            var rows = content.querySelectorAll(".toc-row");
            Array.prototype.forEach.call(rows, function (row) {
                var link = row.querySelector("a.toc-link");
                var isActive = !!(link && Nav.activeId && link.dataset.target === Nav.activeId);
                row.classList.toggle("is-active", isActive);
                if (link) {
                    if (isActive) link.setAttribute("aria-current", "location");
                    else link.removeAttribute("aria-current");
                }
            });
            var parents = content.querySelectorAll("li.toc-item.has-children");
            Array.prototype.forEach.call(parents, function (item) {
                var hidesActive = item.classList.contains("is-collapsed") &&
                    !!item.querySelector('a.toc-link[data-target="' + Nav.activeId + '"]') &&
                    !item.querySelector(":scope > .toc-row a.toc-link[data-target='" + Nav.activeId + "']");
                item.classList.toggle("has-active-descendant", hidesActive);
            });
        },

        buildToC: function (headings) {
            this.headings = headings || [];
            this.activeId = null;
            this._branchId = 0;
            var host = $("toc-content");
            host.innerHTML = "";

            if (!this.headings.length) {
                var p = document.createElement("p");
                p.className = "toc-empty";
                p.textContent =
                    "This document has no headings, so there is no outline to show.";
                host.appendChild(p);
                Nav.syncCollapseAllControl();
                return;
            }

            var rootUl = this.buildHeadingList(
                this.headings,
                "toc-list",
                "toc-link",
                Nav.TOC_LABEL_LIMIT,
            );
            this.addBranchControls(rootUl);
            host.appendChild(rootUl);
            Nav.syncCollapseAllControl();
            Nav.syncActiveIndicators();
            Nav.syncTocOverflow();
        },

        bind: function () {
            this.restoreTocWidth();
            this.bindTocResize();
            $("toc-content").addEventListener("click", function (e) {
                var toggle = e.target.closest("button.toc-toggle");
                if (toggle) {
                    e.preventDefault();
                    Nav.toggleBranch(toggle.closest("li.toc-item"));
                    return;
                }
                var link = e.target.closest("a.toc-link");
                if (!link) return;
                e.preventDefault();
                Nav.goTo(link.dataset.target || link.getAttribute("href"));
                if (isMobileWidth()) App.closeToc();
            });
            var collapseAll = $("toc-collapse-all");
            if (collapseAll) {
                collapseAll.addEventListener("click", function () {
                    var parents = $("toc-content").querySelectorAll("li.toc-item.has-children");
                    var allCollapsed = parents.length > 0 &&
                        Array.prototype.every.call(parents, function (item) {
                            return item.classList.contains("is-collapsed");
                        });
                    Nav.setAllCollapsed(!allCollapsed);
                });
            }

            /* Phones/tablets pan long outline labels sideways with the
               scrollbar hidden; the trailing fade only shows while
               off-screen content remains (see the media query). */
            this.bindTocOverflow();

            window.addEventListener(
                "scroll",
                function () {
                    Nav.onScroll();
                },
                { passive: true },
            );

            window.addEventListener("hashchange", function () {
                var id = decodeURIComponent(
                    window.location.hash.replace(/^#/, ""),
                );
                if (id && document.getElementById(id)) {
                    Nav.scrollToHeading(id);
                    Nav.setActive(id);
                }
            });

            /* Orientation changes / resizes shift heading geometry — the
               active-section highlight would drift without a re-measure.
               Fixed-position popovers would keep a stale anchor, so they
               close (they are pointer-dismissable anyway). */
            var reMeasure = function () {
                App.closePopovers();
                Nav.updateActive();
                Nav.updateChrome();
            };
            window.addEventListener("resize", reMeasure);
            window.addEventListener("orientationchange", reMeasure);

            var btnTop = $("btn-top");
            if (btnTop) btnTop.addEventListener("click", Nav.goTop);
        },

        goTo: function (id) {
            var el = document.getElementById(id);
            if (!el) return;
            Nav.scrollToHeading(id);
            Nav.setActive(id);
            try {
                history.replaceState(null, "", "#" + encodeURIComponent(id));
            } catch (e) {
                /* Some browsers restrict the history API on file:// — the
                   scroll already happened, so a hash fallback is cosmetic. */
                try {
                    window.location.hash = "#" + id;
                } catch (e2) {}
            }
        },

        scrollToHeading: function (id) {
            var el = document.getElementById(id);
            if (!el) return;
            var behavior = prefersReducedMotion() ? "auto" : "smooth";
            try {
                el.scrollIntoView({ behavior: behavior, block: "start" });
            } catch (e) {
                try {
                    window.scrollTo(0, el.offsetTop - HEADING_SCROLL_OFFSET);
                } catch (e2) {}
            }
        },

        setActive: function (id) {
            if (!id) return;
            this.activeId = id;
            /* The active row is indicated by its marker and label turning
               the accent colour, and by aria-current="location" on the
               link. Collapsed branches are never re-expanded by the
               scroll position: a collapsed parent that hides the active
               heading is flagged with a trailing dot instead. The active
               row itself is never scrolled into view — its distinctive
               state is enough, and the drawer keeps the reader's own
               scroll position. */
            this.syncActiveIndicators();
        },

        /* The drawer's body owns its own scrolling on every layout, so
           the outline can measure itself. On phones/tablets long labels
           pan sideways instead of truncating; the two classes below let
           CSS fade the trailing edge only while hidden content remains. */
        bindTocOverflow: function () {
            var body = $("toc-content");
            if (!body) return;
            body.addEventListener("scroll", function () {
                Nav.syncTocOverflow();
            }, { passive: true });
            window.addEventListener("resize", function () {
                Nav.syncTocOverflow();
            }, { passive: true });
            try {
                var media = safeMatchMedia(MOBILE_QUERY);
                if (media && typeof media.addEventListener === "function") {
                    media.addEventListener("change", function () {
                        Nav.syncTocOverflow();
                    });
                }
            } catch (e) {}
            if (typeof ResizeObserver === "function") {
                var observer = new ResizeObserver(function () {
                    Nav.syncTocOverflow();
                });
                observer.observe(body);
                var tree = body.querySelector(".toc-list");
                if (tree) observer.observe(tree);
            }
        },

        syncTocOverflow: function () {
            var body = $("toc-content");
            if (!body) return;
            var hasOverflow = isMobileWidth() &&
                body.scrollWidth > body.clientWidth + 1;
            var atEnd = body.scrollLeft + body.clientWidth >= body.scrollWidth - 2;
            body.classList.toggle("has-horizontal-overflow", hasOverflow);
            body.classList.toggle("at-horizontal-end", !hasOverflow || atEnd);
        },

        onScroll: function () {
            if (Nav._tick) return;
            Nav._tick = true;
            requestAnimationFrame(function () {
                Nav._tick = false;
                App.updateToolbarAutoHide(window.scrollY || window.pageYOffset || 0);
                if (App.state !== "reading" || !Nav.headings.length) {
                    Nav.updateChrome();
                    return;
                }
                Nav.updateActive();
                Nav.saveScroll();
                Nav.updateChrome();
                Tables.update();
            });
        },

        /* Reading aids (R16): thin progress bar + back-to-top after two
           viewports. Both ride the existing rAF-batched scroll tick. */
        updateChrome: function () {
            var fill = document.getElementById("read-progress-fill");
            var top = $("btn-top");
            if (App.state !== "reading") {
                if (fill) fill.style.width = "0%";
                if (top) top.hidden = true;
                return;
            }
            var doc = document.documentElement;
            var maxScroll =
                Math.max(
                    doc.scrollHeight || 0,
                    document.body ? document.body.scrollHeight : 0,
                ) - (window.innerHeight || 0);
            var y = window.scrollY || window.pageYOffset || 0;
            var pct =
                maxScroll > 0
                    ? Math.min(100, Math.max(0, (y / maxScroll) * 100))
                    : 0;
            if (fill) fill.style.width = pct.toFixed(2) + "%";
            if (top) top.hidden = y < (window.innerHeight || 0) * 2;
        },

        goTop: function () {
            var behavior = prefersReducedMotion() ? "auto" : "smooth";
            try {
                window.scrollTo({ top: 0, behavior: behavior });
            } catch (e) {
                try {
                    window.scrollTo(0, 0);
                } catch (e2) {}
            }
        },

        updateActive: function () {
            var headings = Nav.headings;
            if (!headings.length) return;
            var scrollY = window.scrollY || window.pageYOffset || 0;
            var fromTop = scrollY + HEADING_SCROLL_OFFSET;
            var activeId = headings[0].id;

            for (var i = 0; i < headings.length; i++) {
                var el = document.getElementById(headings[i].id);
                if (!el) continue;
                var top =
                    el.getBoundingClientRect().top +
                    (window.scrollY || window.pageYOffset || 0);
                if (top <= fromTop) activeId = headings[i].id;
            }

            var doc = document.documentElement;
            var atBottom =
                window.innerHeight + scrollY >=
                Math.max(doc.scrollHeight, document.body.scrollHeight) - 4;
            if (atBottom) activeId = headings[headings.length - 1].id;

            Nav.setActive(activeId);
        },

        restoreScroll: function () {
            if (App._keepScrollY != null) {
                var pinned = App._keepScrollY;
                App._keepScrollY = null;
                var pin = function () {
                    try {
                        window.scrollTo(0, pinned);
                    } catch (e) {}
                };
                pin();
                raf2(pin);
                return;
            }
            var hash = decodeURIComponent(
                window.location.hash.replace(/^#/, ""),
            );
            if (hash && document.getElementById(hash)) {
                raf2(function () {
                    Nav.scrollToHeading(hash);
                    Nav.setActive(hash);
                });
                return;
            }
            var saved = Nav.readScroll(App.current && App.current.id);
            if (saved) {
                raf2(function () {
                    try {
                        window.scrollTo(0, saved);
                    } catch (e) {}
                });
            }
        },

        readScroll: function (docId) {
            if (!docId) return 0;
            try {
                return (
                    parseInt(
                        sessionStorage.getItem(LS_PREFIX + "scroll:" + docId),
                        10,
                    ) || 0
                );
            } catch (e) {
                return 0;
            }
        },

        saveScroll: function () {
            if (!App.current) return;
            var now = Date.now();
            if (Nav._lastSave && now - Nav._lastSave < 400) return;
            Nav._lastSave = now;
            try {
                sessionStorage.setItem(
                    LS_PREFIX + "scroll:" + App.current.id,
                    String(window.scrollY || 0),
                );
            } catch (e) {}
        },

        saveScrollNow: function () {
            Nav._lastSave = Date.now();
            if (!App.current) return;
            try {
                sessionStorage.setItem(
                    LS_PREFIX + "scroll:" + App.current.id,
                    String(window.scrollY || 0),
                );
            } catch (e) {}
        },
    };

