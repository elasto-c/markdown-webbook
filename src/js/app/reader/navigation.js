/* Table of contents, scrollspy and reading progress
 * Dependencies: the application document lifecycle.
 * This source fragment is assembled into the private application IIFE by build.js.
 */

    /* ============================== Nav (R6) =============================== */

    var Nav = {
        headings: [],
        activeId: null,

        buildToC: function (headings) {
            this.headings = headings;
            var host = $("toc-content");
            host.innerHTML = "";

            if (!headings.length) {
                var p = document.createElement("p");
                p.className = "toc-empty";
                p.textContent =
                    "This document has no headings, so there is no outline to show.";
                host.appendChild(p);
                return;
            }

            var rootUl = document.createElement("ul");
            rootUl.className = "toc-list";
            host.appendChild(rootUl);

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

                if (h.level > parent.level && parent.li) {
                    var sub = parent.li.querySelector(
                        ":scope > ul",
                    );
                    if (!sub) {
                        sub = document.createElement("ul");
                        sub.className = "toc-list";
                        parent.li.appendChild(sub);
                    }
                    targetUl = sub;
                }

                var li = document.createElement("li");
                var a = document.createElement("a");
                a.className = "toc-link";
                a.href = "#" + h.id;
                a.textContent = h.text;
                a.dataset.target = h.id;
                li.appendChild(a);
                targetUl.appendChild(li);

                stack.push({ level: h.level, ul: targetUl, li: li });
            });
        },

        bind: function () {
            $("toc-content").addEventListener("click", function (e) {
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
            if (this.activeId === id) return;
            this.activeId = id;
            var links = $("toc-content").querySelectorAll("a.toc-link");
            Array.prototype.forEach.call(links, function (a) {
                var isActive = a.dataset.target === id;
                a.classList.toggle("active", isActive);
                if (isActive) a.setAttribute("aria-current", "true");
                else a.removeAttribute("aria-current");
            });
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
            /* A document without headings has no scrollspy state to update
               — and reading headings[0] unguarded once crashed the load. */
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

            /* Bottom edge: mark the last section as active. */
            var doc = document.documentElement;
            var atBottom =
                window.innerHeight + scrollY >=
                Math.max(doc.scrollHeight, document.body.scrollHeight) - 4;
            if (atBottom) activeId = headings[headings.length - 1].id;

            Nav.setActive(activeId);
            var activeLink = $("toc-content").querySelector(
                'a.toc-link[data-target="' +
                    (activeId && activeId.replace(/"/g, '\\"')) +
                    '"]',
            );
            if (activeLink && isMobileWidth() === false) {
                try {
                    activeLink.scrollIntoView({ block: "nearest" });
                } catch (e) {}
            }
        },

        restoreScroll: function () {
            /* Render-triggering setting changes (Raw HTML) pin the exact
               live position: the hash branch would yank the reader back to
               the last TOC/permalink anchor, and the sessionStorage value
               can be up to 400 ms stale. Consume-once, restored immediately
               and again after two frames (post-layout settle). */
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

        /* Unthrottled variant for render-triggering setting changes: the
           persisted position must match the pinned one exactly. */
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

