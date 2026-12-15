/* Table of contents, scrollspy and reading progress
 * Dependencies: the application document lifecycle.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ============================== Nav (R6) =============================== */

    var Nav = {
        headings: [],
        activeId: null,
        _branchId: 0,

        /* Build the existing heading hierarchy once from Enhancer's records.
           Both the interactive outline and print contents use this function,
           so skipped heading levels and generated IDs cannot drift apart. */
        buildHeadingList: function (headings, listClass, linkClass) {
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
                var a = document.createElement("a");
                a.className = linkClass || "toc-link";
                a.href = "#" + h.id;
                a.textContent = h.text;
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

        addBranchControls: function (rootUl) {
            var items = rootUl.querySelectorAll("li");
            Array.prototype.forEach.call(items, function (li) {
                var link = li.querySelector(":scope > a.toc-link");
                var branch = li.querySelector(":scope > ul");
                if (!link) return;

                var row = document.createElement("div");
                row.className = "toc-row";
                li.insertBefore(row, link);
                row.appendChild(link);

                if (!branch) return;

                branch.classList.add("toc-branch");
                branch.id = Nav.nextBranchId();
                branch.hidden = true;

                var toggle = document.createElement("button");
                toggle.type = "button";
                toggle.className = "toc-toggle";
                toggle.setAttribute("aria-expanded", "false");
                toggle.setAttribute("aria-controls", branch.id);
                toggle.setAttribute("aria-label", "Expand section: " + link.textContent);
                toggle.title = "Expand section";
                toggle.innerHTML =
                    '<svg class="toc-chevron" viewBox="0 0 24 24" aria-hidden="true">' +
                    '<path d="m9 18 6-6-6-6"></path></svg>';
                row.appendChild(toggle);
            });
        },

        setBranchExpanded: function (button, expanded) {
            var id = button && button.getAttribute("aria-controls");
            var branch = id ? document.getElementById(id) : null;
            if (!branch || !branch.classList.contains("toc-branch")) return false;
            branch.hidden = !expanded;
            button.setAttribute("aria-expanded", expanded ? "true" : "false");
            var link = button.parentElement && button.parentElement.querySelector("a.toc-link");
            var label = link ? link.textContent : "section";
            button.setAttribute(
                "aria-label",
                (expanded ? "Collapse section: " : "Expand section: ") + label,
            );
            button.title = expanded ? "Collapse section" : "Expand section";
            return true;
        },

        toggleBranch: function (button) {
            if (!button) return;
            var id = button.getAttribute("aria-controls");
            var branch = id ? document.getElementById(id) : null;
            if (!branch) return;
            var expanded = button.getAttribute("aria-expanded") === "true";
            if (!expanded) {
                Nav.setBranchExpanded(button, true);
                return;
            }

            /* Never hide the current heading. This prevents a collapsed active
               path from being immediately reopened by every scrollspy frame. */
            var activeLink = null;
            var links = $("toc-content").querySelectorAll("a.toc-link");
            Array.prototype.forEach.call(links, function (link) {
                if (link.dataset.target === Nav.activeId) activeLink = link;
            });
            if (activeLink && branch.contains(activeLink)) return;

            /* If keyboard focus is inside a branch, return it to the disclosure
               before hiding descendants so focus is never stranded. */
            if (branch.contains(document.activeElement)) button.focus();
            Nav.setBranchExpanded(button, false);
        },

        expandAncestors: function (link) {
            if (!link) return;
            var item = link.closest("li");
            while (item && item.parentElement) {
                var branch = item.parentElement;
                if (!branch.classList || !branch.classList.contains("toc-branch")) break;
                var parentItem = branch.parentElement;
                var toggle = parentItem && parentItem.querySelector(":scope > .toc-row > .toc-toggle");
                if (toggle && branch.hidden) Nav.setBranchExpanded(toggle, true);
                item = parentItem;
            }
        },

        syncActiveBranchControls: function (activeLink) {
            var toggles = $("toc-content").querySelectorAll("button.toc-toggle");
            Array.prototype.forEach.call(toggles, function (button) {
                var branch = document.getElementById(button.getAttribute("aria-controls"));
                var containsActive = !!(activeLink && branch && branch.contains(activeLink));
                button.setAttribute("aria-disabled", containsActive ? "true" : "false");
                var rowLink = button.parentElement && button.parentElement.querySelector("a.toc-link");
                var label = rowLink ? rowLink.textContent : "section";
                if (containsActive) {
                    button.title = "This section contains the current heading";
                    button.setAttribute("aria-label", "Expanded section contains the current heading: " + label);
                } else {
                    var expanded = button.getAttribute("aria-expanded") === "true";
                    button.title = expanded ? "Collapse section" : "Expand section";
                    button.setAttribute("aria-label", (expanded ? "Collapse section: " : "Expand section: ") + label);
                }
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
                return;
            }

            var rootUl = this.buildHeadingList(this.headings, "toc-list", "toc-link");
            this.addBranchControls(rootUl);
            host.appendChild(rootUl);
        },

        bind: function () {
            $("toc-content").addEventListener("click", function (e) {
                var toggle = e.target.closest("button.toc-toggle");
                if (toggle) {
                    e.preventDefault();
                    Nav.toggleBranch(toggle);
                    return;
                }
                var link = e.target.closest("a.toc-link");
                if (!link) return;
                e.preventDefault();
                Nav.goTo(link.dataset.target || link.getAttribute("href"));
                if (isMobileWidth()) App.closeToc();
            });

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
            var changed = this.activeId !== id;
            this.activeId = id;
            var activeLink = null;
            var links = $("toc-content").querySelectorAll("a.toc-link");
            Array.prototype.forEach.call(links, function (a) {
                var isActive = a.dataset.target === id;
                a.classList.toggle("active", isActive);
                var row = a.closest(".toc-row");
                if (row) row.classList.toggle("is-active", isActive);
                if (isActive) {
                    a.setAttribute("aria-current", "true");
                    activeLink = a;
                } else {
                    a.removeAttribute("aria-current");
                }
            });

            /* An active descendant must remain visible. Calling this on every
               update is cheap: only collapsed ancestors are changed. */
            this.expandAncestors(activeLink);
            this.syncActiveBranchControls(activeLink);
            if (changed && activeLink && !isMobileWidth()) {
                try {
                    activeLink.scrollIntoView({ block: "nearest" });
                } catch (e) {}
            }
        },

        onScroll: function () {
            if (Nav._tick) return;
            Nav._tick = true;
            requestAnimationFrame(function () {
                Nav._tick = false;
                if (App.state !== "reading" || !Nav.headings.length) {
                    Nav.updateChrome();
                    return;
                }
                Nav.updateActive();
                Nav.saveScroll();
                Nav.updateChrome();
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

